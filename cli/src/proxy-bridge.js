/**
 * 本地代理桥探测（晋升#5，CLI v0.3.10）。
 *
 * 本 VM 出口只能走本地 CONNECT 桥 127.0.0.1:18080（见 browser.js 注释）。
 * 此前桥未监听/假死（监听但上游死）时故障表现为导航超时，易误报登录失效。
 * 本模块在启动浏览器前探测：TCP 连接 + HTTP CONNECT mp.toutiao.com:443，
 * 区分 not_listening / upstream_dead，报错明确指出代理桥问题与重启路径。
 *
 * 环境变量：
 * - TOUTIAO_OPS_PROXY：桥地址（默认 http://127.0.0.1:18080），off=直连不探测
 * - TOUTIAO_OPS_PROXY_BRIDGE_SCRIPT：桥脚本路径（重启提示/自动重启用）
 * - TOUTIAO_OPS_PROXY_AUTORESTART=1：探测失败时显式自动启动桥脚本并复探一次
 *   （默认关闭；永不静默杀已有进程）
 */
import net from 'node:net';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const DEFAULT_PROXY_URL = 'http://127.0.0.1:18080';
export const DEFAULT_BRIDGE_SCRIPT = join(
  homedir(), 'workspace', 'dub-toutiao-chain-20261206', 'proxybridge.py',
);

export function proxyBridgeUrl(env = process.env) {
  const v = env.TOUTIAO_OPS_PROXY;
  if (v === 'off' || v === 'none' || v === '') return v === '' ? DEFAULT_PROXY_URL : null;
  return v || DEFAULT_PROXY_URL;
}

function defaultDial(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const socket = net.connect({ host: u.hostname, port: Number(u.port || 80) });
    let buf = '';
    let settled = false;
    const done = (fn, arg) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      fn(arg);
    };
    socket.setTimeout(timeoutMs);
    socket.on('connect', () => {
      socket.write('CONNECT mp.toutiao.com:443 HTTP/1.1\r\nHost: mp.toutiao.com:443\r\n\r\n');
    });
    socket.on('data', (chunk) => {
      buf += chunk.toString('latin1');
      if (buf.includes('\r\n\r\n') || buf.length > 4096) done(resolve, buf);
    });
    socket.on('timeout', () => {
      const e = new Error(`proxy bridge probe timeout after ${timeoutMs}ms`);
      e.code = 'PROBE_TIMEOUT';
      done(reject, e);
    });
    socket.on('error', (err) => done(reject, err));
    socket.on('close', () => {
      if (buf) done(resolve, buf);
    });
  });
}

/**
 * 探测代理桥。deps.dial(url, timeoutMs) 可注入（测试）。
 * 返回 { ok, status: ok|disabled|not_listening|upstream_dead, url, detail? }
 */
export async function probeProxyBridge(opts = {}) {
  const url = opts.url !== undefined ? opts.url : proxyBridgeUrl(opts.env || process.env);
  if (!url) return { ok: true, status: 'disabled', url: null };
  const dial = opts.dial || defaultDial;
  const timeoutMs = opts.timeoutMs || 4000;
  try {
    const resp = await dial(url, timeoutMs);
    const m = String(resp).match(/HTTP\/[\d.]+ (\d+)/);
    if (m && m[1] === '200') return { ok: true, status: 'ok', url };
    return {
      ok: false, status: 'upstream_dead', url,
      detail: m ? `CONNECT 返回 HTTP ${m[1]}` : 'CONNECT 无有效响应',
    };
  } catch (err) {
    if (err.code === 'ECONNREFUSED' || err.code === 'EADDRNOTAVAIL') {
      return { ok: false, status: 'not_listening', url, detail: err.message };
    }
    // 已连上但超时/被重置：桥在监听但上游不通（假死）
    return { ok: false, status: 'upstream_dead', url, detail: err.message };
  }
}

export function formatProxyBridgeError(probe, env = process.env) {
  const script = env.TOUTIAO_OPS_PROXY_BRIDGE_SCRIPT || DEFAULT_BRIDGE_SCRIPT;
  const what = probe.status === 'not_listening'
    ? `本地代理桥未监听（${probe.url}）`
    : `本地代理桥假死：监听中但上游不通（${probe.url}${probe.detail ? `，${probe.detail}` : ''}）`;
  return `${what}，这是代理问题、不是登录失效。重启代理桥：python3 ${script}（后台运行后重试）；` +
    '或设 TOUTIAO_OPS_PROXY_AUTORESTART=1 让 CLI 自动启动桥脚本；' +
    '若本机可直连，设 TOUTIAO_OPS_PROXY=off 关闭代理。';
}

function defaultSpawnBridge(env) {
  const script = env.TOUTIAO_OPS_PROXY_BRIDGE_SCRIPT || DEFAULT_BRIDGE_SCRIPT;
  const child = spawn('python3', [script], { detached: true, stdio: 'ignore' });
  child.unref();
}

/**
 * 启动浏览器前的代理桥门禁：探测失败抛 PROXY_BRIDGE_DOWN（不静默杀进程）；
 * 仅当显式 TOUTIAO_OPS_PROXY_AUTORESTART=1 时启动桥脚本并复探一次。
 */
export async function ensureProxyBridge(opts = {}) {
  const env = opts.env || process.env;
  const url = opts.url !== undefined ? opts.url : proxyBridgeUrl(env);
  const probe = await probeProxyBridge({ ...opts, url, env });
  if (probe.ok) return probe;
  if (env.TOUTIAO_OPS_PROXY_AUTORESTART === '1') {
    (opts.spawnBridge || (() => defaultSpawnBridge(env)))();
    await new Promise((r) => setTimeout(r, opts.sleepMs !== undefined ? opts.sleepMs : 1500));
    const again = await probeProxyBridge({ ...opts, url, env });
    if (again.ok) return { ...again, restarted: true };
    const err = new Error(formatProxyBridgeError(again, env));
    err.code = 'PROXY_BRIDGE_DOWN';
    err.probe = again;
    throw err;
  }
  const err = new Error(formatProxyBridgeError(probe, env));
  err.code = 'PROXY_BRIDGE_DOWN';
  err.probe = probe;
  throw err;
}
