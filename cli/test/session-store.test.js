/**
 * session-store.js 单元测试：openssl AES-256 加密备份/恢复/遗忘 ~/.toutiao-ops，
 * 以及 auth check 未登录时先从备份恢复。全部在临时目录内进行，不碰真实会话。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, statSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  sessionPaths, backupSession, restoreSession, forgetBackup, hasBackup, checkWithRestore,
} from '../src/session-store.js';

const MARKER = 'fake-sessionid-PLAINTEXT-MARKER-123';

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'tto-sess-'));
  const sessionDir = join(root, 'home', '.toutiao-ops');
  const secretsDir = join(root, 'hws', '.secrets');
  mkdirSync(join(sessionDir, 'accounts', 'default', 'browser-data', 'Default', 'Cache'), { recursive: true });
  writeFileSync(join(sessionDir, 'accounts', 'default', 'browser-data', 'Default', 'Cookies'), MARKER);
  writeFileSync(join(sessionDir, 'accounts', 'default', 'browser-data', 'Default', 'Cache', 'big.bin'), 'x'.repeat(1000));
  writeFileSync(join(sessionDir, 'accounts', 'default', 'meta.json'), '{"username":"u"}');
  return { root, opts: { sessionDir, secretsDir } };
}

const mode = (p) => statSync(p).mode & 0o777;

describe('backup / restore / forget', () => {
  it('备份加密落盘 0600，密钥首次生成 0600 且复用，密文不含明文', () => {
    const { root, opts } = setup();
    const p = sessionPaths(opts);
    assert.equal(p.backup, join(opts.secretsDir, 'toutiao-session.enc'));
    assert.equal(p.key, join(opts.secretsDir, 'toutiao.key'));
    const r1 = backupSession(opts);
    assert.equal(r1.ok, true);
    assert.equal(r1.key_created, true);
    assert.equal(mode(p.backup), 0o600);
    assert.equal(mode(p.key), 0o600);
    assert.equal(mode(opts.secretsDir), 0o700);
    assert.ok(!readFileSync(p.backup).includes(Buffer.from(MARKER)));
    assert.ok(!JSON.stringify(r1).includes(MARKER));
    const key1 = readFileSync(p.key, 'utf8');
    const r2 = backupSession(opts);
    assert.equal(r2.key_created, false);
    assert.equal(readFileSync(p.key, 'utf8'), key1);
    assert.equal(hasBackup(opts), true);
    rmSync(root, { recursive: true, force: true });
  });

  it('清空会话后恢复：内容一致，缓存目录不进备份', () => {
    const { root, opts } = setup();
    backupSession(opts);
    rmSync(opts.sessionDir, { recursive: true, force: true });
    const r = restoreSession(opts);
    assert.equal(r.ok, true);
    const cookies = join(opts.sessionDir, 'accounts', 'default', 'browser-data', 'Default', 'Cookies');
    assert.equal(readFileSync(cookies, 'utf8'), MARKER);
    assert.ok(!existsSync(join(opts.sessionDir, 'accounts', 'default', 'browser-data', 'Default', 'Cache', 'big.bin')));
    rmSync(root, { recursive: true, force: true });
  });

  it('恢复会替换已登出的旧会话目录，且不留旧副本', () => {
    const { root, opts } = setup();
    backupSession(opts);
    writeFileSync(join(opts.sessionDir, 'accounts', 'default', 'meta.json'), '{"stale":true}');
    restoreSession(opts);
    assert.equal(readFileSync(join(opts.sessionDir, 'accounts', 'default', 'meta.json'), 'utf8'), '{"username":"u"}');
    assert.deepEqual(readdirSync(dirname(opts.sessionDir)), ['.toutiao-ops']);
    rmSync(root, { recursive: true, force: true });
  });

  it('密钥错误 → 恢复失败且不破坏现有目录', () => {
    const { root, opts } = setup();
    backupSession(opts);
    writeFileSync(sessionPaths(opts).key, 'wrong-key\n');
    const r = restoreSession(opts);
    assert.equal(r.ok, false);
    assert.ok(existsSync(join(opts.sessionDir, 'accounts', 'default', 'meta.json')));
    rmSync(root, { recursive: true, force: true });
  });

  it('无备份时恢复如实失败', () => {
    const { root, opts } = setup();
    const r = restoreSession(opts);
    assert.equal(r.ok, false);
    assert.match(r.error, /备份不存在/);
    rmSync(root, { recursive: true, force: true });
  });

  it('forget 删除备份与密钥（shred）', () => {
    const { root, opts } = setup();
    backupSession(opts);
    const r = forgetBackup(opts);
    assert.equal(r.ok, true);
    assert.equal(existsSync(sessionPaths(opts).backup), false);
    assert.equal(existsSync(sessionPaths(opts).key), false);
    assert.equal(hasBackup(opts), false);
    rmSync(root, { recursive: true, force: true });
  });
});

describe('checkWithRestore', () => {
  const opts = { sessionDir: '/x', secretsDir: '/y' };

  it('已登录 → 不恢复', async () => {
    let restored = 0;
    const r = await checkWithRestore(opts, {
      check: async () => ({ logged_in: true }),
      restore: () => { restored++; return { ok: true }; },
      hasBackup: () => true,
    });
    assert.equal(r.logged_in, true);
    assert.equal(restored, 0);
    assert.equal(r.restored_from_backup, false);
  });

  it('未登录 + 有备份 → 恢复后再检查', async () => {
    const results = [{ logged_in: false }, { logged_in: true, username: 'u' }];
    const r = await checkWithRestore(opts, {
      check: async () => results.shift(),
      restore: () => ({ ok: true }),
      hasBackup: () => true,
    });
    assert.equal(r.logged_in, true);
    assert.equal(r.restored_from_backup, true);
  });

  it('恢复失败或恢复后仍未登录 → 提示需要新 cookie', async () => {
    const r1 = await checkWithRestore(opts, {
      check: async () => ({ logged_in: false }),
      restore: () => ({ ok: false, error: 'bad decrypt' }),
      hasBackup: () => true,
    });
    assert.equal(r1.logged_in, false);
    assert.match(r1.message, /新 cookie/i);
    assert.equal(r1.restore_error, 'bad decrypt');
    const r2 = await checkWithRestore(opts, {
      check: async () => ({ logged_in: false }),
      restore: () => ({ ok: true }),
      hasBackup: () => true,
    });
    assert.equal(r2.logged_in, false);
    assert.equal(r2.restored_from_backup, true);
    assert.match(r2.message, /新 cookie/i);
  });

  it('无备份 / --no-restore → 不恢复', async () => {
    let restored = 0;
    const deps = {
      check: async () => ({ logged_in: false }),
      restore: () => { restored++; return { ok: true }; },
      hasBackup: () => false,
    };
    const r = await checkWithRestore(opts, deps);
    assert.equal(r.logged_in, false);
    assert.equal(restored, 0);
    await checkWithRestore({ ...opts, restore: false }, { ...deps, hasBackup: () => true });
    assert.equal(restored, 0);
  });
});

describe('仓库卫生', () => {
  it('.gitignore 排除 .secrets 与加密备份/密钥', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const gi = readFileSync(join(here, '..', '..', '.gitignore'), 'utf8');
    assert.match(gi, /^\.secrets\/?$/m);
    assert.match(gi, /^\*\.enc$/m);
    assert.match(gi, /^\*\.key$/m);
  });
});
