import { launchBrowser, closeBrowser, sleep, waitForStable, dismissOverlays } from './browser.js';
import { ensureLoggedIn } from './auth-guard.js';

const CONTENT_PAGE = 'https://mp.toutiao.com/profile_v4/manage/content/all';

const TYPE_MAP = {
  all: '',
  article: 'article',
  video: 'video',
  weitoutiao: 'weitoutiao',
};

const STATUS_MAP = {
  published: 'published',
  reviewing: 'reviewing',
  rejected: 'rejected',
};

// ── 纯函数：作品条目归一化（CLI v0.3.6，comment post 复用）────────────
// 归一化字段以增量方式添加（itemId/groupId/title/type/status/url），
// 原始字段原样保留，现有调用方（content list 回执 items/count）不受影响。

export const CONTENT_TYPES = ['article', 'video', 'weitoutiao'];

/** 按类型+ID 构造前台 URL；未知类型/空 ID 返回 null，绝不编造。 */
export function buildContentUrl(type, id) {
  if (id == null || String(id).trim() === '') return null;
  const sid = String(id).trim();
  if (type === 'article') return `https://www.toutiao.com/article/${sid}/`;
  if (type === 'video') return `https://www.toutiao.com/video/${sid}/`;
  if (type === 'weitoutiao') return `https://www.toutiao.com/w/${sid}/`;
  return null;
}

/** 从条目字段/URL 推断类型：article|video|weitoutiao|unknown。 */
export function inferContentType(raw = {}) {
  const url = raw.url || raw.article_url || raw.share_url || '';
  if (/toutiao\.com\/video\//.test(url)) return 'video';
  if (/toutiao\.com\/w\//.test(url)) return 'weitoutiao';
  if (/toutiao\.com\/article\//.test(url)) return 'article';
  const t = String(raw.article_type ?? raw.type ?? raw.content_type ?? raw.media_type ?? '');
  if (t === 'video' || t === '3' || /视频/.test(t)) return 'video';
  if (t === 'weitoutiao' || /微头条/.test(t)) return 'weitoutiao';
  if (t === 'article' || /图文|文章/.test(t)) return 'article';
  if (raw.is_video === true || raw.is_video === 1) return 'video';
  if (raw.videoInfo && typeof raw.videoInfo === 'object') return 'video';
  return 'unknown';
}

/**
 * 状态归一化：published|reviewing|draft|rejected|private|unknown。
 * 文本优先；数字码仅认已知 ItemStatus=20（已发布，2026-12-12 实测），
 * 其余数字码如实 unknown，不猜。
 */
export function normalizeContentStatus(raw = {}) {
  // 实测（2026-12-13 合集核查 + 2026-12-15 作品列表）：reviewInfo.status=3
  // = 仅我可见，即使 itemStatus=20（已发布）也非公开，优先判 private。
  const reviewStatus = raw.reviewInfo?.status ?? raw.review_info?.status ?? raw.review_status;
  if (reviewStatus === 3 || reviewStatus === '3') return 'private';
  const text = String(
    raw.status_text ?? raw.status_label ?? raw.review_status_text
    ?? (typeof raw.status === 'string' ? raw.status : '') ?? '',
  );
  if (/仅我可见|仅自己可见|私密/.test(text)) return 'private';
  if (/草稿/.test(text)) return 'draft';
  if (/未通过|驳回|拒绝|违规/.test(text)) return 'rejected';
  if (/审核中|审查中|审核/.test(text)) return 'reviewing';
  if (/已发布|发布成功|已上线|published/i.test(text)) return 'published';
  const code = raw.item_status ?? raw.itemStatus ?? raw.ItemStatus ?? (typeof raw.status === 'number' ? raw.status : null);
  if (code === 20 || code === '20') return 'published';
  return 'unknown';
}

/** 单条作品归一化：原字段保留 + itemId/groupId/title/type/status/url。 */
export function normalizeContentItem(raw = {}) {
  const itemIdRaw = raw.item_id ?? raw.itemId ?? raw.item_id_str ?? raw.gidStr ?? raw.id_str ?? raw.id ?? null;
  const groupIdRaw = raw.group_id ?? raw.groupId ?? raw.groupID ?? raw.group_id_str ?? null;
  const itemId = itemIdRaw == null || itemIdRaw === '' ? null : String(itemIdRaw);
  const groupId = groupIdRaw == null || groupIdRaw === '' ? null : String(groupIdRaw);
  const type = inferContentType(raw);
  // articleURL/displayURL 实测为 m.toutiaoimg.com schema 链接，非前台 URL，
  // 不采用；优先真实前台链接，否则按类型+ID 构造。
  const frontUrl = [raw.url, raw.article_url, raw.share_url]
    .find((u) => typeof u === 'string' && /toutiao\.com\/(article|video|w)\//.test(u));
  const url = frontUrl || buildContentUrl(type, itemId || groupId) || null;
  return {
    ...raw,
    itemId,
    groupId,
    title: raw.title ?? '',
    type,
    status: normalizeContentStatus(raw),
    url,
  };
}

/** 从拦截到的 API 响应数组里摊平作品条目并归一化（防御式多形状）。 */
export function extractContentItems(apiDataList = []) {
  const items = [];
  const pushAll = (arr) => {
    if (!Array.isArray(arr)) return;
    for (const it of arr) {
      if (!it || typeof it !== 'object') continue;
      // mp_provider 真实形状（2026-12-15 实测）：assembleCell.itemCell
      // { articleBase:{gidStr,title,itemStatus,visibilityLevel}, videoInfo, reviewInfo }
      const cell = it.assembleCell?.itemCell;
      if (cell?.articleBase?.gidStr) {
        items.push(normalizeContentItem({ ...cell.articleBase, videoInfo: cell.videoInfo, reviewInfo: cell.reviewInfo }));
        continue;
      }
      if ((it.item_id ?? it.itemId ?? it.item_id_str ?? it.gidStr ?? it.id_str ?? it.group_id) != null) {
        items.push(normalizeContentItem(it));
      }
    }
  };
  for (const d of apiDataList || []) {
    if (!d || typeof d !== 'object') continue;
    pushAll(d.data?.data);
    pushAll(d.data?.items);
    pushAll(d.data?.list);
    pushAll(d.data?.articles);
    // mp_provider 的 data 是数字键对象（0..9），不是数组
    if (d.data && typeof d.data === 'object' && !Array.isArray(d.data)) pushAll(Object.values(d.data));
    pushAll(d.data);
    pushAll(d.items);
    pushAll(d.list);
  }
  return items;
}

/** 在自己作品列表中按 itemId 或 groupId 精确匹配。 */
export function findOwnContent(items, articleId) {
  if (!Array.isArray(items) || articleId == null) return null;
  const target = String(articleId);
  return items.find((i) => i.itemId === target || i.groupId === target) || null;
}

const COMMENT_BLOCKED_STATUSES = {
  reviewing: '作品审核中，尚未公开，不能发一级评论；等审核通过公开后再试',
  draft: '作品还是草稿，未发布，不能发一级评论；先发布并过审后再试',
  rejected: '作品审核未通过/已驳回，不能发一级评论',
  private: '作品仅我可见（非公开已发布），不能发一级评论；改公开并过审后再试',
};

/** 状态拦截：非公开已发布状态返回拦截原因（含 status 标识），否则 null。 */
export function commentBlockReason(item) {
  const status = item?.status;
  if (status && COMMENT_BLOCKED_STATUSES[status]) {
    return `${COMMENT_BLOCKED_STATUSES[status]}（status=${status}）`;
  }
  return null;
}

// ── 浏览器流程 ────────────────────────────────────────────────────────

async function scrapeContentPage(page) {
  const apiResponses = [];
  const onResponse = async (response) => {
    const url = response.url();
    // 实测（2026-12-15）：作品列表接口为 /api/feed/mp_provider/v1/；
    // 旧的 /api/+article 宽松过滤会误拦消息列表（msg_list）。
    if (url.includes('mp_provider')
      || (url.includes('/pgc/ma/') && url.includes('content'))) {
      try {
        const json = await response.json();
        apiResponses.push({ url, data: json });
      } catch {}
    }
  };
  page.on('response', onResponse);
  try {
    await page.goto(CONTENT_PAGE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitForStable(page);
    await sleep(2000, 3000);
    await dismissOverlays(page);
  } finally {
    page.off?.('response', onResponse);
  }
  return apiResponses;
}

async function scrapeContentDom(page) {
  return page.evaluate(() => {
    const rows = document.querySelectorAll('[class*="content-item"], [class*="article-item"], table tbody tr, [class*="list"] > div[class*="item"]');
    return Array.from(rows).map(row => {
      const link = row.querySelector('a[href*="toutiao.com/article/"], a[href*="toutiao.com/video/"], a[href*="toutiao.com/w/"], [class*="title"] a, td:first-child a');
      const title = row.querySelector('[class*="title"] a, [class*="title"] span, td:first-child a')?.textContent?.trim() || '';
      const status = row.querySelector('[class*="status"], [class*="state"]')?.textContent?.trim() || '';
      const reads = row.querySelector('[class*="read"], [class*="view"]')?.textContent?.trim() || '';
      const comments = row.querySelector('[class*="comment"]')?.textContent?.trim() || '';
      const time = row.querySelector('[class*="time"], [class*="date"], time')?.textContent?.trim() || '';
      const url = link?.href || '';
      const idMatch = url.match(/toutiao\.com\/(?:article|video|w)\/(\d+)/);
      return { title, status, reads, comments, time, url, item_id: idMatch ? idMatch[1] : null };
    }).filter(i => i.title);
  });
}

/**
 * 获取作品列表。
 * 导航到内容管理页后，通过拦截 + 浏览器内 fetch 获取结构化数据。
 * v0.3.6：回执增量新增 normalized_items（归一化条目），items/count 原样保留。
 */
export async function listContent(opts) {
  const { context, page } = await launchBrowser(opts);
  try {
    await ensureLoggedIn(page);
    const apiResponses = await scrapeContentPage(page);

    if (apiResponses.length > 0) {
      return {
        success: true,
        source: 'api_intercept',
        items: apiResponses.map(r => r.data),
        normalized_items: extractContentItems(apiResponses.map(r => r.data)),
        count: apiResponses.length,
      };
    }

    // 回退：从 DOM 提取
    const items = await scrapeContentDom(page);
    return {
      success: true,
      source: 'dom_scrape',
      items,
      normalized_items: items.map(normalizeContentItem),
      count: items.length,
      page: parseInt(opts.page) || 1,
    };
  } finally {
    await closeBrowser(context);
  }
}

/**
 * 在自己作品列表中解析指定作品（comment post --article-id 路径复用）。
 * 调用方须已 ensureLoggedIn。返回归一化条目（含精确前台 url 与 status），
 * 列表中找不到返回 null（调用方决定 --type 兜底拼 URL 或报错）。
 * 注意：只查作品管理页当前加载的列表（首页），更早的作品可能不在其中。
 */
export async function resolveOwnContent(page, articleId) {
  const apiResponses = await scrapeContentPage(page);
  const fromApi = findOwnContent(extractContentItems(apiResponses.map(r => r.data)), articleId);
  if (fromApi) return fromApi;
  const domItems = (await scrapeContentDom(page)).map(normalizeContentItem);
  return findOwnContent(domItems, articleId);
}
