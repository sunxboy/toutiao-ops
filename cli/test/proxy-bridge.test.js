/**
 * proxy-bridge.js 单元测试（晋升#5）：本地代理桥 127.0.0.1:18080
 * 未监听/假死（监听但上游死）探测与报错口径。注入假 dial，不碰真实网络。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  proxyBridgeUrl, probeProxyBridge, formatProxyBridgeError, ensureProxyBridge,
} from '../src/proxy-bridge.js';

describe('proxyBridgeUrl', () => {
  it('默认 127.0.0.1:18080，环境变量可覆盖，off 关闭', () => {
    assert.equal(proxyBridgeUrl({}), 'http://127.0.0.1:18080');
    assert.equal(proxyBridgeUrl({ TOUTIAO_OPS_PROXY: 'http://127.0.0.1:9999' }), 'http://127.0.0.1:9999');
    assert.equal(proxyBridgeUrl({ TOUTIAO_OPS_PROXY: 'off' }), null);
  });
});

describe('probeProxyBridge', () => {
  it('CONNECT 200 → ok', async () => {
    const r = await probeProxyBridge({ dial: async () => 'HTTP/1.1 200 Connection Established\r\n\r\n' });
    assert.equal(r.ok, true);
    assert.equal(r.status, 'ok');
  });

  it('连接被拒 → not_listening', async () => {
    const r = await probeProxyBridge({
      dial: async () => { const e = new Error('connect ECONNREFUSED 127.0.0.1:18080'); e.code = 'ECONNREFUSED'; throw e; },
    });
    assert.equal(r.ok, false);
    assert.equal(r.status, 'not_listening');
  });

  it('监听但 CONNECT 非 200 / 超时 → upstream_dead（假死）', async () => {
    const r1 = await probeProxyBridge({ dial: async () => 'HTTP/1.1 502 Bad Gateway\r\n\r\n' });
    assert.equal(r1.ok, false);
    assert.equal(r1.status, 'upstream_dead');
    const r2 = await probeProxyBridge({
      dial: async () => { const e = new Error('probe timeout'); e.code = 'PROBE_TIMEOUT'; throw e; },
    });
    assert.equal(r2.status, 'upstream_dead');
  });

  it('proxy 关闭时不探测直接 ok', async () => {
    let dialed = 0;
    const r = await probeProxyBridge({ url: null, dial: async () => { dialed++; return ''; } });
    assert.equal(r.ok, true);
    assert.equal(r.status, 'disabled');
    assert.equal(dialed, 0);
  });
});

describe('formatProxyBridgeError', () => {
  it('明确指出代理桥问题 + 重启路径 + 直连逃生口，不误报登录失效', () => {
    const msg = formatProxyBridgeError({ ok: false, status: 'not_listening', url: 'http://127.0.0.1:18080' });
    assert.match(msg, /代理桥/);
    assert.match(msg, /未监听/);
    assert.match(msg, /proxybridge\.py/);
    assert.match(msg, /TOUTIAO_OPS_PROXY=off/);
    assert.match(msg, /不是.*登录|非登录/);
    const dead = formatProxyBridgeError({ ok: false, status: 'upstream_dead', url: 'http://127.0.0.1:18080' });
    assert.match(dead, /假死|上游/);
  });
});

describe('ensureProxyBridge', () => {
  it('探测失败默认不自动重启、不杀进程，抛 PROXY_BRIDGE_DOWN', async () => {
    let spawned = 0;
    await assert.rejects(
      ensureProxyBridge({
        env: {},
        dial: async () => { const e = new Error('refused'); e.code = 'ECONNREFUSED'; throw e; },
        spawnBridge: () => { spawned++; },
      }),
      (err) => err.code === 'PROXY_BRIDGE_DOWN' && /代理桥/.test(err.message),
    );
    assert.equal(spawned, 0);
  });

  it('显式 TOUTIAO_OPS_PROXY_AUTORESTART=1 时启动桥脚本并复探一次', async () => {
    let calls = 0; let spawned = 0;
    const r = await ensureProxyBridge({
      env: { TOUTIAO_OPS_PROXY_AUTORESTART: '1' },
      dial: async () => {
        calls++;
        if (calls === 1) { const e = new Error('refused'); e.code = 'ECONNREFUSED'; throw e; }
        return 'HTTP/1.1 200 OK\r\n\r\n';
      },
      spawnBridge: () => { spawned++; },
      sleepMs: 0,
    });
    assert.equal(spawned, 1);
    assert.equal(r.ok, true);
    assert.equal(r.restarted, true);
  });
});
