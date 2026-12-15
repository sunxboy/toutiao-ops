/**
 * 存草稿后的草稿箱核验（CLI v0.3.4；v0.3.5 契约规范化）。
 *
 * 平台「存草稿」只回到草稿箱列表、不返回 draft_id（2026-12 五条任务
 * 复现，draft-id-not-returned）。存草稿后进入草稿箱
 * https://mp.toutiao.com/profile_v4/manage/draft，
 * 等列表真正加载（「共 N 条内容」N>0 且条目已渲染、连续两次快照一致，
 * 而不是 0 条占位），按标题 + 时长定位刚存的那条，整页截图留证。
 *
 * 契约（v0.3.5，下游 publish_result 可原样抄录）：
 *   - draft_id：恒为 null（显式字段）。平台不返回，永不编造，
 *     也永不拿列表条目 ID 冒充；条目 ID 改名 draft_item_id 作证据。
 *   - draft_verified: true/false（标题与时长都匹配才为 true；
 *     核验失败/异常为 false，不冒充已核验，更不冒充已发布）
 *   - draft_verification：证据对象，字段恒齐全（见
 *     normalizeDraftVerification），缺失如实 null/false。
 *   - screenshot：草稿箱截图路径
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const DRAFT_BOX_URL = 'https://mp.toutiao.com/profile_v4/manage/draft';
const DURATION_TOLERANCE_S = 2;

export function parseDraftCount(text) {
  const m = /共\s*(\d+)\s*条内容/.exec(text || '');
  return m ? Number(m[1]) : null;
}

export function parseDurationText(s) {
  const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s || '');
  if (!m) return null;
  const nums = [m[1], m[2], m[3]].filter((x) => x !== undefined).map(Number);
  return nums.length === 3 ? nums[0] * 3600 + nums[1] * 60 + nums[2] : nums[0] * 60 + nums[1];
}

export function formatDuration(sec) {
  const t = Math.round(Number(sec));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function normalizeTitle(t) {
  return String(t || '').replace(/\s+/g, ' ').trim();
}

const ID_PARAM_RE = /[?&#](?:pgc_id|item_id|group_id|draft_id|article_id|id)=(\d{6,})/;
const ID_PATH_RE = /\/(\d{15,})(?:[/?#]|$)/;

/**
 * 条目 ID：链接参数/路径或 data-* 属性里的长数字；取不到返回 null。
 * 注意：这是草稿箱列表条目的 pgc/item ID，不是平台 draft_id；
 * 回执里以 draft_item_id 呈现（v0.3.5 起），draft_id 恒 null。
 */
export function extractDraftId(item = {}) {
  for (const href of item.hrefs || []) {
    const m = ID_PARAM_RE.exec(href) || ID_PATH_RE.exec(href);
    if (m) return m[1];
  }
  for (const [k, v] of Object.entries(item.attrs || {})) {
    if (/id/i.test(k) && /^\d{6,}$/.test(String(v))) return String(v);
  }
  return null;
}

function titleMatches(listTitle, wanted) {
  const a = normalizeTitle(listTitle);
  const b = normalizeTitle(wanted);
  if (!a || !b) return false;
  if (a === b) return true;
  // 列表可能截断长标题（…/...）
  const cut = a.replace(/(…|\.\.\.)$/, '');
  return cut !== a && cut.length >= 8 && b.startsWith(cut);
}

/** 按标题 + 时长定位；返回首个（最新）匹配。 */
export function matchDraftItem(items = [], { title, durationS } = {}) {
  const byTitle = items.filter((it) => titleMatches(it.title, title));
  if (!byTitle.length) {
    return { item: null, title_match: false, duration_match: null, same_title_count: 0 };
  }
  if (durationS == null) {
    return { item: byTitle[0], title_match: true, duration_match: null, same_title_count: byTitle.length };
  }
  const ok = byTitle.find((it) => {
    const d = parseDurationText(it.duration);
    return d != null && Math.abs(d - Number(durationS)) <= DURATION_TOLERANCE_S;
  });
  return {
    item: ok || byTitle[0],
    title_match: true,
    duration_match: Boolean(ok),
    same_title_count: byTitle.length,
  };
}

/**
 * 页面内抓取草稿箱快照：{ text, items:[{title, duration, hrefs, attrs}] }。
 * 以时长角标（mm:ss）为锚向上找条目容器（容器内只含一个时长角标且有「编辑」）。
 */
export function scrapeDraftList() {
  /* eslint-disable no-undef */
  const DUR = /^\s*▶?\s*\d{1,2}:\d{2}(?::\d{2})?\s*$/;
  const isBadge = (el) => el.children.length <= 2 && (el.textContent || '').length < 16
    && DUR.test(el.textContent || '');
  // 只取最内层的时长角标（外层包裹元素文本相同，不能重复计数）
  const isLeafBadge = (el) => isBadge(el) && ![...el.querySelectorAll('*')].some(isBadge);
  const badges = [...document.querySelectorAll('body *')].filter(isLeafBadge);
  const seen = new Set();
  const items = [];
  for (const badge of badges) {
    let node = badge;
    while (node.parentElement && node.parentElement !== document.body) {
      const parent = node.parentElement;
      const n = [...parent.querySelectorAll('*')].filter(isLeafBadge).length;
      if (n > 1) break;
      node = parent;
      if ((node.innerText || '').includes('编辑') && (node.innerText || '').length > 10) break;
    }
    if (seen.has(node)) continue;
    seen.add(node);
    const lines = (node.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean);
    const skip = /^(编辑|删除|刚刚|▶?\s*\d{1,2}:\d{2}(:\d{2})?|\d+\s*(分钟|小时|天)前|昨日.*|\d{2}-\d{2}.*|\d{4}-\d{2}-\d{2}.*)$/;
    const title = lines.filter((l) => !skip.test(l)).sort((a, b) => b.length - a.length)[0] || '';
    const hrefs = [...node.querySelectorAll('a[href]')].map((a) => a.href);
    if (node.closest('a[href]')) hrefs.push(node.closest('a[href]').href);
    const attrs = {};
    for (const el of [node, ...node.querySelectorAll('*')].slice(0, 200)) {
      for (const at of el.attributes || []) {
        if (/^data-.*id/i.test(at.name) && /^\d{6,}$/.test(at.value)) attrs[at.name] = at.value;
      }
    }
    items.push({ title, duration: (badge.textContent || '').trim(), hrefs, attrs });
  }
  return { text: document.body.innerText.slice(0, 4000), items };
  /* eslint-enable no-undef */
}

function ready(snap) {
  const count = parseDraftCount(snap && snap.text);
  const n = (snap && snap.items && snap.items.length) || 0;
  return n > 0 && (count == null || count > 0);
}

function sameSnap(a, b) {
  if (!a || !b) return false;
  const key = (s) => JSON.stringify((s.items || []).map((i) => [i.title, i.duration]));
  return key(a) === key(b) && parseDraftCount(a.text) === parseDraftCount(b.text);
}

/**
 * 在草稿箱核验刚存的草稿。
 * @param page Playwright page（或测试替身：url/goto/evaluate/screenshot）
 * @param {object} o { title, durationS, screenshotDir, timeoutMs=90000, pollMs=2000, sleepFn }
 */
export async function verifyDraftInList(page, o = {}) {
  const timeoutMs = o.timeoutMs ?? 90000;
  const pollMs = o.pollMs ?? 2000;
  const sleepFn = o.sleepFn || ((ms) => new Promise((r) => setTimeout(r, ms)));
  if (!String(page.url()).includes('/manage/draft')) {
    await page.goto(DRAFT_BOX_URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
  }
  const start = Date.now();
  let prev = null;
  let snap = null;
  let loaded = false;
  for (;;) {
    snap = await page.evaluate(scrapeDraftList).catch(() => null);
    if (ready(snap) && sameSnap(prev, snap)) { loaded = true; break; }
    if (ready(snap) && (Date.now() - start) >= timeoutMs) { loaded = true; break; }
    if (Date.now() - start >= timeoutMs) break;
    prev = snap;
    await sleepFn(pollMs);
  }
  let screenshot = null;
  if (o.screenshotDir) {
    mkdirSync(o.screenshotDir, { recursive: true });
    screenshot = join(o.screenshotDir, `draft-box-${Date.now()}.png`);
    try {
      await page.screenshot({ path: screenshot, fullPage: true });
    } catch {
      screenshot = null;
    }
  }
  const listCount = parseDraftCount(snap && snap.text);
  if (!loaded) {
    return normalizeDraftVerification({
      draft_verified: false, screenshot, title_match: false, duration_match: null,
      expected_duration: o.durationS == null ? null : formatDuration(o.durationS),
      list_count: listCount, reason: 'list_not_loaded',
    });
  }
  const m = matchDraftItem(snap.items, { title: o.title, durationS: o.durationS });
  const verified = m.title_match && (m.duration_match === true || (o.durationS == null && m.same_title_count === 1));
  return normalizeDraftVerification({
    draft_verified: Boolean(verified),
    draft_item_id: m.item ? extractDraftId(m.item) : null,
    screenshot,
    title_match: m.title_match,
    duration_match: m.duration_match,
    expected_duration: o.durationS == null ? null : formatDuration(o.durationS),
    matched: m.item ? { title: m.item.title, duration: m.item.duration } : null,
    same_title_count: m.same_title_count,
    list_count: listCount,
    reason: verified ? 'matched' : (m.title_match ? 'duration_mismatch_or_unknown' : 'title_not_found'),
  });
}

/**
 * 规范化草稿核验证据对象（v0.3.5 契约）：字段恒齐全、类型恒定。
 * draft_id 恒 null；带入的旧式 draft_id（条目 ID）迁移到 draft_item_id。
 * 任意分支（匹配/不匹配/列表未加载/核验异常/空输入）都过此函数，
 * 下游 publish_result 可原样抄录，不必再做缺字段防御。
 */
export function normalizeDraftVerification(v = {}) {
  const o = v && typeof v === 'object' ? v : {};
  return {
    draft_verified: o.draft_verified === true,
    draft_id: null,
    draft_item_id: o.draft_item_id ?? o.draft_id ?? null,
    screenshot: o.screenshot ?? null,
    title_match: o.title_match === true,
    duration_match: o.duration_match ?? null,
    expected_duration: o.expected_duration ?? null,
    matched: o.matched ?? null,
    same_title_count: o.same_title_count ?? 0,
    list_count: o.list_count ?? null,
    reason: o.reason ?? 'not_verified',
  };
}

/**
 * 规范化发布回执中的草稿字段（v0.3.5 契约）：字段恒存在。
 * 传核验对象（或异常兜底对象）→ 草稿路径，draft_verified 恒 boolean；
 * 传 null/undefined → 非草稿路径，draft_verified=null（不适用），
 * draft_verification=null。draft_id 恒 null，永不编造。
 */
export function buildDraftReceipt(verification) {
  if (verification == null) {
    return {
      draft_id: null,
      draft_item_id: null,
      draft_verified: null,
      draft_screenshot: null,
      draft_box_url: DRAFT_BOX_URL,
      draft_verification: null,
    };
  }
  const v = normalizeDraftVerification(verification);
  return {
    draft_id: null,
    draft_item_id: v.draft_item_id,
    draft_verified: v.draft_verified,
    draft_screenshot: v.screenshot,
    draft_box_url: DRAFT_BOX_URL,
    draft_verification: v,
  };
}

/** 本地视频时长（秒）；ffprobe 不可用返回 null。 */
export function probeVideoDurationS(file) {
  try {
    const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration',
      '-of', 'csv=p=0', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const v = parseFloat(out.trim());
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}
