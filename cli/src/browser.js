import { chromium } from 'playwright-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import { homedir } from 'os';
import { join } from 'path';
import { mkdirSync } from 'fs';
import { ensureProxyBridge, proxyBridgeUrl } from './proxy-bridge.js';

chromium.use(StealthPlugin());

// TOUTIAO_OPS_DIR 可覆盖会话目录（测试/恢复用），默认 ~/.toutiao-ops
const BASE_DIR = process.env.TOUTIAO_OPS_DIR || join(homedir(), '.toutiao-ops');
const DEFAULT_ACCOUNT = 'default';

const DEFAULT_VIEWPORT = { width: 1440, height: 900 };

const LAUNCH_ARGS = [
  '--disable-blink-features=AutomationControlled',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-infobars',
];

/**
 * 获取指定账号的数据目录路径。
 */
export function getAccountDir(account) {
  return join(BASE_DIR, 'accounts', account || DEFAULT_ACCOUNT);
}

/**
 * 获取指定账号的浏览器数据目录。
 */
export function getBrowserDataDir(account) {
  return join(getAccountDir(account), 'browser-data');
}

/**
 * 获取指定账号的截图目录。
 */
export function getScreenshotDir(account) {
  return join(getAccountDir(account), 'screenshots');
}

/**
 * 启动持久化浏览器上下文。
 * 会话数据按账号隔离，保存在 ~/.toutiao-ops/accounts/<name>/browser-data/。
 *
 * @param {object} opts
 * @param {string} [opts.account="default"]
 * @param {boolean} [opts.headless=false]
 * @returns {{ context: BrowserContext, page: Page }}
 */
export async function launchBrowser(opts = {}) {
  const userDataDir = getBrowserDataDir(opts.account);
  mkdirSync(userDataDir, { recursive: true });

  const headless = Boolean(opts.headless);

  // LOCAL PATCH (2026-12-06): this VM egresses only via hatch-egress-proxy.
  // Direct Chromium proxy auth fails (ERR_TUNNEL_CONNECTION_FAILED); a local
  // CONNECT bridge at 127.0.0.1:18080 (workspace/dub-toutiao-chain-20261206/
  // proxybridge.py) forwards with Basic auth and works. The egress proxy
  // MITMs TLS with the hatch-egress CA, which Chromium does not trust, so
  // ignoreHTTPSErrors is required on this VM.
  // 晋升#5：启动浏览器前探测代理桥（未监听/假死明确报错，不误报登录失效；
  // TOUTIAO_OPS_PROXY=off 直连，AUTORESTART=1 显式自动启动桥脚本）。
  const proxyUrl = proxyBridgeUrl();
  await ensureProxyBridge({ url: proxyUrl });
  const proxy = proxyUrl ? { server: proxyUrl } : undefined;

  const context = await chromium.launchPersistentContext(userDataDir, {
    headless,
    ...(proxy ? { proxy } : {}),
    ignoreHTTPSErrors: true,
    viewport: DEFAULT_VIEWPORT,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    args: LAUNCH_ARGS,
    ignoreDefaultArgs: ['--enable-automation'],
    permissions: [],
    geolocation: undefined,
  });

  // 预先拒绝地理位置等权限，避免弹出浏览器权限请求
  try {
    await context.grantPermissions([], { origin: 'https://mp.toutiao.com' });
  } catch {}

  // LOCAL PATCH (2026-12-13): ByteDance CDN hosts (bytegoofy/bytescm/
  // byte-gslb/ibytedapm) fail in Chromium through the egress bridge with
  // net::ERR_FAILED (mp sub-apps never load: "网络错误，加载页面失败",
  // no file input on the upload page), while curl through the same bridge
  // returns 200. Fulfill GETs to those hosts via curl through the bridge.
  // context.route (not page.route) is required; stale sub-app cache in the
  // persistent profile must also be cleared or the bad page sticks.
  try {
    const { execFile } = await import('child_process');
    const { promisify } = await import('util');
    const execFileP = promisify(execFile);
    await context.route(/bytegoofy\.com|bytescm\.com|byte-gslb\.com|ibytedapm\.com/, async (route) => {
      const req = route.request();
      if (req.method() !== 'GET') return route.continue().catch(() => {});
      try {
        const { stdout } = await execFileP('curl',
          ['-s', '--max-time', '30', ...(proxyUrl ? ['-x', proxyUrl] : []), '-D', '-', req.url()],
          { maxBuffer: 64 * 1024 * 1024, encoding: 'buffer' });
        // curl -D through a CONNECT proxy prints tunnel headers first.
        let buf = stdout;
        while (buf.slice(0, 5).toString() === 'HTTP/') {
          const sep0 = buf.indexOf('\r\n\r\n');
          if (sep0 < 0) break;
          const rest = buf.slice(sep0 + 4);
          if (rest.slice(0, 5).toString() === 'HTTP/') { buf = rest; continue; }
          break;
        }
        const sep = buf.indexOf('\r\n\r\n');
        const head = buf.slice(0, sep).toString();
        const body = buf.slice(sep + 4);
        const status = parseInt((head.match(/HTTP\/[\d.]+ (\d+)/) || [])[1] || '200', 10);
        const ct = (head.match(/content-type:\s*([^\r\n]+)/i) || [])[1] || 'application/octet-stream';
        await route.fulfill({ status, contentType: ct.trim(), body,
          headers: { 'access-control-allow-origin': '*', 'access-control-allow-credentials': 'true' } });
      } catch {
        await route.abort().catch(() => {});
      }
    });
  } catch {}

  const page = context.pages()[0] || await context.newPage();
  try {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.clearBrowserCache').catch(() => {});
    for (const origin of ['https://mp.toutiao.com', 'https://lf6-cdn2-tos.bytegoofy.com']) {
      await cdp.send('Storage.clearDataForOrigin', {
        origin,
        storageTypes: 'appcache,cache_storage,service_workers,local_storage,indexeddb,websql',
      }).catch(() => {});
    }
  } catch {}
  return { context, page };
}

/**
 * 安全关闭浏览器上下文
 */
export async function closeBrowser(context) {
  if (context) {
    await context.close();
  }
}

/**
 * 随机延迟，模拟人类操作节奏
 */
export function sleep(min = 200, max = 800) {
  const ms = Math.floor(Math.random() * (max - min + 1)) + min;
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * 模拟人类打字：逐字输入并带随机间隔
 */
export async function humanType(page, selector, text) {
  await page.click(selector);
  for (const ch of text) {
    await page.keyboard.type(ch, { delay: 50 + Math.random() * 120 });
  }
}

/**
 * 等待页面网络基本空闲后再操作
 */
export async function waitForStable(page, timeout = 10000) {
  await page.waitForLoadState('networkidle', { timeout }).catch(() => {});
}

/**
 * 关闭页面上所有弹窗、模态框、横幅、权限提示等遮挡物。
 * 头条后台常见遮挡：活动弹窗、位置权限弹窗、新手引导、首发激励等。
 * 在任何需要点击页面元素之前调用。
 */
export async function dismissOverlays(page) {
  // 关闭浏览器级别权限弹窗（地理位置等）
  page.context().on('page', () => {});
  try {
    // 拒绝位置权限
    await page.context().grantPermissions([], { origin: 'https://mp.toutiao.com' });
  } catch {}

  for (let round = 0; round < 3; round++) {
    await sleep(500, 800);

    // 在 DOM 里关闭各种弹窗
    const closed = await page.evaluate(() => {
      let count = 0;

      // 通用关闭按钮（模态框右上角 X）
      const closeSelectors = [
        '.byte-modal-wrapper .byte-modal-close',
        '.byte-modal-wrapper [class*="close"]',
        '[class*="modal"] [class*="close"]',
        '[class*="dialog"] [class*="close"]',
        '[class*="popup"] [class*="close"]',
        '[role="dialog"] [class*="close"]',
        '[class*="banner"] [class*="close"]',
        '[class*="toast"] [class*="close"]',
        '[class*="guide"] [class*="close"]',
        '[class*="tip"] [class*="close"]',
      ];
      for (const sel of closeSelectors) {
        document.querySelectorAll(sel).forEach(el => {
          try { if (typeof el.click === 'function') el.click(); count++; } catch {}
        });
      }

      // "我知道了"、"已知悉"、"关闭"、"一律不允许" 等确认/关闭按钮
      const dismissTexts = ['我知道了', '已知悉', '知道了', '关闭', '一律不允许', '不再提示', '稍后再说', '取消', '跳过'];
      const allButtons = document.querySelectorAll('button, [role="button"], a, span, div');
      for (const btn of allButtons) {
        const text = btn.textContent?.trim();
        if (text && dismissTexts.some(t => text === t || text.startsWith(t))) {
          try {
            const rect = btn.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0 && rect.width < 400) {
              btn.click();
              count++;
            }
          } catch {}
        }
      }

      // 隐藏所有 modal wrapper 和 drawer
      document.querySelectorAll('.byte-modal-wrapper, [class*="zoomModal"], [class*="modal-mask"], .byte-drawer-wrapper, [class*="drawer-mask"]').forEach(el => {
        el.style.display = 'none';
        count++;
      });

      // 隐藏 banner 遮挡
      document.querySelectorAll('[class*="banner-image"], [class*="banner-wrap"], [class*="banner-container"]').forEach(el => {
        el.style.display = 'none';
        count++;
      });

      return count;
    });

    if (closed === 0) break;
  }

  // 再按一次 Escape 兜底
  await page.keyboard.press('Escape').catch(() => {});
  await sleep(300, 500);
}

/**
 * 在浏览器上下文内发起 fetch 请求（自动携带 Cookie/Referer）
 */
export async function browserFetch(page, url, fetchOpts = {}) {
  return page.evaluate(async ({ url, opts }) => {
    const res = await fetch(url, {
      credentials: 'include',
      ...opts,
    });
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('json')) {
      return { ok: res.ok, status: res.status, data: await res.json() };
    }
    return { ok: res.ok, status: res.status, data: await res.text() };
  }, { url, opts: fetchOpts });
}
