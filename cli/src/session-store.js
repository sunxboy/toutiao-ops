/**
 * 登录态持久化（CLI v0.3.4）。
 *
 * 沙箱重置会清空非持久 home 下的 ~/.toutiao-ops（2026-12-14 两条任务 Stage 6
 * 因此阻塞）。auth login 成功后把整个会话目录 tar.gz 后用 openssl
 * AES-256-CBC（PBKDF2，20 万轮，加盐）加密备份到持久工作区：
 *
 *   备份：/workspace/work/hws/.secrets/toutiao-session.enc（0600）
 *   密钥：/workspace/work/hws/.secrets/toutiao.key（0600，首次自动生成，与备份分开存放）
 *   目录：/workspace/work/hws/.secrets（0700）
 *
 * 可用环境变量覆盖：TOUTIAO_OPS_SECRETS_DIR（备份目录）、TOUTIAO_OPS_DIR（会话目录）。
 * 浏览器缓存（Cache/Code Cache/GPUCache 等）、Singleton 锁与截图不进备份。
 * 任何输出只含路径与字节数，绝不打印会话/密钥内容。
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  existsSync, mkdirSync, writeFileSync, chmodSync, renameSync, rmSync, statSync,
  readdirSync, mkdtempSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, basename } from 'node:path';

export const DEFAULT_SECRETS_DIR = '/workspace/work/hws/.secrets';
export const BACKUP_NAME = 'toutiao-session.enc';
export const KEY_NAME = 'toutiao.key';

const EXCLUDES = [
  'Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache',
  'GrShaderCache', 'GraphiteDawnCache', 'ShaderCache', 'component_crx_cache',
  'Crashpad', 'screenshots', 'Singleton*', '*.tmp',
];

const OPENSSL_ARGS = '-aes-256-cbc -pbkdf2 -iter 200000 -md sha256';

export function defaultSessionDir() {
  return process.env.TOUTIAO_OPS_DIR || join(homedir(), '.toutiao-ops');
}

export function sessionPaths(opts = {}) {
  const sessionDir = opts.sessionDir || defaultSessionDir();
  const secretsDir = opts.secretsDir || process.env.TOUTIAO_OPS_SECRETS_DIR || DEFAULT_SECRETS_DIR;
  return {
    sessionDir,
    secretsDir,
    backup: join(secretsDir, BACKUP_NAME),
    key: join(secretsDir, KEY_NAME),
  };
}

function ensureSecretsDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  // 双保险：目录内自带 .gitignore，即使被放进某个仓库也不会被提交
  const gi = join(dir, '.gitignore');
  if (!existsSync(gi)) writeFileSync(gi, '*\n', { mode: 0o600 });
}

function ensureKey(keyPath) {
  if (existsSync(keyPath)) {
    chmodSync(keyPath, 0o600);
    return false;
  }
  writeFileSync(keyPath, randomBytes(48).toString('base64') + '\n', { mode: 0o600, flag: 'wx' });
  chmodSync(keyPath, 0o600);
  return true;
}

function shellQuoteExcludes() {
  return EXCLUDES.map((e) => `--exclude='${e}'`).join(' ');
}

function runBash(script, env) {
  try {
    execFileSync('bash', ['-c', `set -o pipefail; umask 077; ${script}`], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'ignore', 'pipe'],
      maxBuffer: 1024 * 1024,
    });
    return { ok: true };
  } catch (err) {
    // stderr 只来自 tar/openssl 的诊断信息，截断后返回，不含会话内容
    const stderr = (err.stderr ? err.stderr.toString() : err.message || '').trim();
    return { ok: false, error: stderr.slice(-300) || `exit ${err.status}` };
  }
}

export function hasBackup(opts = {}) {
  const p = sessionPaths(opts);
  return existsSync(p.backup) && existsSync(p.key);
}

/** 加密备份整个会话目录。 */
export function backupSession(opts = {}) {
  const p = sessionPaths(opts);
  if (!existsSync(p.sessionDir)) {
    return { ok: false, error: `会话目录不存在：${p.sessionDir}` };
  }
  ensureSecretsDir(p.secretsDir);
  const keyCreated = ensureKey(p.key);
  const tmp = `${p.backup}.tmp-${process.pid}`;
  const r = runBash(
    `tar -C "$SRC_PARENT" ${shellQuoteExcludes()} -czf - "$SRC_NAME" | ` +
      `openssl enc ${OPENSSL_ARGS} -salt -pass "file:$KEY" -out "$OUT"`,
    { SRC_PARENT: dirname(p.sessionDir), SRC_NAME: basename(p.sessionDir), KEY: p.key, OUT: tmp },
  );
  if (!r.ok) {
    rmSync(tmp, { force: true });
    return { ok: false, error: `备份失败：${r.error}`, key_created: keyCreated };
  }
  chmodSync(tmp, 0o600);
  renameSync(tmp, p.backup);
  return {
    ok: true,
    backup: p.backup,
    key: p.key,
    bytes: statSync(p.backup).size,
    key_created: keyCreated,
    at: new Date().toISOString(),
  };
}

/** 从加密备份恢复会话目录（替换现有目录；失败时现有目录保持原样）。 */
export function restoreSession(opts = {}) {
  const p = sessionPaths(opts);
  if (!existsSync(p.backup) || !existsSync(p.key)) {
    return { ok: false, error: `备份不存在：${p.backup}（或密钥缺失）` };
  }
  const parent = dirname(p.sessionDir);
  mkdirSync(parent, { recursive: true });
  const stage = mkdtempSync(join(parent, '.toutiao-ops-restore-'));
  try {
    const r = runBash(
      `openssl enc -d ${OPENSSL_ARGS} -pass "file:$KEY" -in "$IN" | tar --no-same-owner -C "$STAGE" -xzf -`,
      { KEY: p.key, IN: p.backup, STAGE: stage },
    );
    if (!r.ok) return { ok: false, error: `解密/解包失败：${r.error}` };
    const entries = readdirSync(stage);
    if (entries.length !== 1) {
      return { ok: false, error: `备份内容异常：顶层条目 ${entries.length} 个` };
    }
    const restored = join(stage, entries[0]);
    let old = null;
    if (existsSync(p.sessionDir)) {
      old = `${p.sessionDir}.restore-old-${Date.now()}`;
      renameSync(p.sessionDir, old);
    }
    try {
      renameSync(restored, p.sessionDir);
    } catch (err) {
      if (old) renameSync(old, p.sessionDir);
      return { ok: false, error: `替换会话目录失败：${err.message}` };
    }
    if (old) rmSync(old, { recursive: true, force: true });
    return { ok: true, restored_to: p.sessionDir, backup: p.backup };
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

/** 删除备份与密钥（shred 覆写后删除）。 */
export function forgetBackup(opts = {}) {
  const p = sessionPaths(opts);
  const shredded = [];
  const errors = [];
  for (const f of [p.backup, p.key]) {
    if (!existsSync(f)) continue;
    try {
      execFileSync('shred', ['-u', '-z', '-n', '3', f], { stdio: ['ignore', 'ignore', 'pipe'] });
    } catch {
      try { rmSync(f, { force: true }); } catch (err) { errors.push(`${f}: ${err.message}`); }
    }
    if (existsSync(f)) errors.push(`${f}: 仍存在`);
    else shredded.push(f);
  }
  return {
    ok: errors.length === 0,
    shredded,
    ...(errors.length ? { errors } : {}),
    message: shredded.length ? '已删除登录态备份与密钥' : '没有可删除的备份',
  };
}

const COOKIE_HINT = '需要新 cookie（auth login --cookies <Netscape Cookie 文件>）或扫码 auth login';
const NEED_COOKIE = `未登录，且无法从加密备份恢复：${COOKIE_HINT}`;

/**
 * 本地会话预检（晋升#4）：账号 browser-data 目录存在且非空才算有本地会话。
 * 无本地会话时 auth check 不应先启动浏览器导航等 120s 超时。
 */
export function hasLocalSession(opts = {}) {
  const p = sessionPaths(opts);
  const dir = join(p.sessionDir, 'accounts', opts.account || 'default', 'browser-data');
  try {
    return existsSync(dir) && readdirSync(dir).length > 0;
  } catch {
    return false;
  }
}

/**
 * auth check 导航异常分类（晋升#4）：代理/网络/超时与会话失效分开，
 * 避免把连接故障误报成未登录、或为连接故障做无谓的备份恢复。
 */
export function classifyCheckError(err) {
  const msg = `${err?.name || ''} ${err?.message || err || ''}`;
  if (/ERR_PROXY|ERR_TUNNEL|proxy|代理/i.test(msg)) return 'proxy_error';
  if (/TimeoutError|timeout[^\n]*exceeded|timed out/i.test(msg)) return 'timeout';
  if (/ERR_NAME_NOT_RESOLVED|ERR_CONNECTION|ERR_NETWORK|ERR_INTERNET|ERR_ADDRESS|ERR_SSL|ERR_CERT|net::/i.test(msg)) return 'network_error';
  return 'unknown_error';
}

const CHECK_ERROR_MESSAGES = {
  proxy_error: '登录检查失败：本地代理连接失败（代理桥可能未监听或已假死），不是会话失效；先恢复代理桥再重试 auth check',
  network_error: '登录检查失败：网络连接失败，不是会话失效；检查网络/代理后重试 auth check',
  timeout: '登录检查超时：页面导航未在时限内完成，可能是网络或代理问题，不是已确认的会话失效；重试 auth check 或检查代理桥',
  unknown_error: '登录检查失败：未知错误，无法确认登录状态',
};

function checkErrorResult(err, account) {
  const reason = classifyCheckError(err);
  return {
    logged_in: false,
    account: account || 'default',
    reason,
    error: String(err?.message || err).slice(0, 300),
    message: CHECK_ERROR_MESSAGES[reason],
  };
}

/**
 * auth check（晋升#4 快速失败口径）：
 * - 无本地会话：不启动浏览器；有备份先恢复再检查一次，无备份/--no-restore
 *   立即返回 reason=no_local_session。
 * - 有本地会话：检查抛代理/网络/超时异常 → 分类返回 reason，不恢复备份；
 *   确认未登录（session_invalid）才尝试备份恢复再检查。
 * deps 便于测试：{ check, restore, hasBackup, hasLocalSession }。
 * opts.restore === false 关闭恢复。
 */
export async function checkWithRestore(opts = {}, deps = {}) {
  const check = deps.check;
  const restore = deps.restore || ((o) => restoreSession(o));
  const backupExists = deps.hasBackup || ((o) => hasBackup(o));
  const localSession = deps.hasLocalSession || ((o) => hasLocalSession(o));
  const account = opts.account || 'default';

  const runCheck = async () => {
    try {
      return await check(opts);
    } catch (err) {
      return checkErrorResult(err, account);
    }
  };
  const isConnError = (r) => r && !r.logged_in && r.reason && r.reason !== 'session_invalid';

  if (!localSession(opts)) {
    if (opts.restore === false || !backupExists(opts)) {
      return {
        logged_in: false,
        account,
        reason: 'no_local_session',
        restored_from_backup: false,
        backup_available: opts.restore === false ? undefined : false,
        message: `无本地登录会话：${COOKIE_HINT}`,
      };
    }
    const r = restore(opts);
    if (!r.ok) {
      return {
        logged_in: false, account, reason: 'no_local_session',
        restored_from_backup: false, restore_error: r.error, message: NEED_COOKIE,
      };
    }
    const after = await runCheck();
    if (after.logged_in) {
      return { ...after, restored_from_backup: true, message: '已从加密备份恢复登录态' };
    }
    if (isConnError(after)) return { ...after, restored_from_backup: true };
    return {
      ...after, reason: 'session_invalid', restored_from_backup: true,
      message: `已从加密备份恢复，但备份里的会话也已失效（cookie 过期）：${COOKIE_HINT}`,
    };
  }

  const first = await runCheck();
  if (first.logged_in) return { ...first, restored_from_backup: false };
  if (isConnError(first)) return { ...first, restored_from_backup: false };
  const invalid = { ...first, reason: first.reason || 'session_invalid' };
  if (opts.restore === false || !backupExists(opts)) {
    return {
      ...invalid,
      restored_from_backup: false,
      backup_available: opts.restore === false ? undefined : false,
      message: opts.restore === false ? (first.message || NEED_COOKIE) : NEED_COOKIE,
    };
  }
  const r = restore(opts);
  if (!r.ok) {
    return { ...invalid, restored_from_backup: false, restore_error: r.error, message: NEED_COOKIE };
  }
  const second = await runCheck();
  if (second.logged_in) {
    return { ...second, restored_from_backup: true, message: '已从加密备份恢复登录态' };
  }
  if (isConnError(second)) return { ...second, restored_from_backup: true };
  return {
    ...second,
    reason: 'session_invalid',
    restored_from_backup: true,
    message: `已从加密备份恢复，但备份里的会话也已失效（cookie 过期）：${COOKIE_HINT}`,
  };
}
