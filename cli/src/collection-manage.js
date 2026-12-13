/**
 * collection-manage.js — 合集 list / create / add。
 *
 * 纯函数（validateCollectionName / findExactCollection / parseCollectionNames）
 * 无浏览器依赖，可单测；浏览器流程走动态 import，沿用 auth/browser 模式。
 *
 * 实测状态（2026-12-13 真实登录态）：
 * - list 已实测：走平台接口（视频合集 GetAlbumInfoByMediaId + 文章合集
 *   fe_api/collection/list），返回真实集数 AlbumItemNum。
 * - create/add 仍未实测：入口已修正为作品管理「合集」页签的视频合集页
 *   （/profile_v4/xigua/content-manage-collections），按钮选择器防御式编写，
 *   找不到时抛带页面文本片段的明确错误，绝不假报成功。
 *
 * 平台限制（2026-12-12/13 实测）：CanAddToAlbum=false 的视频（接口
 * NoAddRightReason=「仅我可见的视频不能被添加到合集」，与 reviewInfo.status=3
 * 一一对应；同为取自站外的较早视频多为 true）加入合集会被剥离为 0 集——
 * add 后必须以 list 核数为准，bound/added 只在核验通过时为 true。
 */

import { existsSync } from 'node:fs';

export const MAX_COLLECTION_NAME_LENGTH = 20;

/** 校验合集名：去空白后 1–20 字。返回 { ok, name } 或 { ok:false, reason }。 */
export function validateCollectionName(raw) {
  if (typeof raw !== 'string') return { ok: false, reason: 'not_a_string' };
  const name = raw.trim();
  if (!name) return { ok: false, reason: 'empty' };
  if ([...name].length > MAX_COLLECTION_NAME_LENGTH) return { ok: false, reason: 'too_long' };
  return { ok: true, name };
}

/**
 * 在合集列表中精确匹配（trim 后全等），不做模糊/包含匹配——
 * 名字相近的合集选错比报错更糟。list 元素可为 string 或 {name}。
 */
export function findExactCollection(list, name) {
  const target = (name || '').trim();
  if (!target || !Array.isArray(list)) return null;
  for (const item of list) {
    const itemName = typeof item === 'string' ? item : item?.name;
    if (typeof itemName === 'string' && itemName.trim() === target) return item;
  }
  return null;
}

export const COLLECTION_COVER_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

/**
 * 校验合集封面选项（纯函数，existsFn 可注入便于单测）。
 * 未提供（null/undefined/空串）合法，返回 { ok:true, cover:null }；
 * 提供时须为存在的图片文件（扩展名 jpg/jpeg/png/webp），平台推荐 1280x720。
 * 尺寸不在本地强校验（无图片解码依赖），由平台裁剪/报错兜底。
 */
export function validateCoverOption(cover, existsFn) {
  if (cover == null || cover === '') return { ok: true, cover: null };
  if (typeof cover !== 'string') return { ok: false, reason: 'not_a_string' };
  const path = cover.trim();
  if (!path) return { ok: true, cover: null };
  const lower = path.toLowerCase();
  if (!COLLECTION_COVER_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    return { ok: false, reason: 'bad_extension' };
  }
  const exists = existsFn || existsSync;
  if (!exists(path)) return { ok: false, reason: 'not_found' };
  return { ok: true, cover: path };
}

/** 从合集管理页文本里粗提取合集名候选（去重、过滤常见 UI 文案）。仅作 list 的 DOM 回退。 */
export function parseCollectionNames(text) {
  const uiWords = new Set([
    '合集管理', '新建合集', '创建合集', '我的合集', '合集', '编辑', '删除',
    '添加作品', '添加视频', '确定', '取消', '保存', '共', '暂无合集',
  ]);
  const names = [];
  const seen = new Set();
  for (const line of String(text || '').split('\n')) {
    const s = line.trim();
    if (!s || uiWords.has(s) || seen.has(s)) continue;
    if (/^\d+\s*(个|集|篇)?$/.test(s)) continue;
    if ([...s].length > MAX_COLLECTION_NAME_LENGTH) continue;
    seen.add(s);
    names.push(s);
  }
  return names;
}

/**
 * 解析视频合集接口 GetAlbumInfoByMediaId 响应（2026-12-13 实测结构）：
 * { status:0, data:{ Items:[{ Title, Id, AlbumItemNum,
 *   ArticleStatusInstance:{ItemStatusCode} }], Total } }
 */
export function parseVideoCollections(json) {
  const items = json?.data?.Items;
  if (!Array.isArray(items)) return [];
  return items.filter((it) => it && it.Title).map((it) => ({
    name: it.Title,
    id: it.Id != null ? String(it.Id) : null,
    kind: 'video',
    item_count: typeof it.AlbumItemNum === 'number' ? it.AlbumItemNum : null,
    status_code: it.ArticleStatusInstance?.ItemStatusCode ?? null,
  }));
}

/**
 * 解析文章合集接口 fe_api/collection/list 响应（2026-12-13 实测：空列表
 * { data:[], total_count:"0" }；非空字段未实测，防御式取常见键名）。
 */
export function parseGraphicCollections(json) {
  const items = Array.isArray(json?.data) ? json.data : [];
  return items.filter(Boolean).map((it) => ({
    name: it.title || it.Title || it.name || it.collection_name || '',
    id: it.id != null ? String(it.id) : (it.Id != null ? String(it.Id) : null),
    kind: 'graphic',
    item_count: it.sub_item_count ?? it.item_count ?? it.AlbumItemNum ?? null,
    status_code: it.status ?? it.ItemStatusCode ?? null,
  })).filter((c) => c.name);
}

// ── 浏览器流程 ────────────────────────────────────────────────

// 2026-12-13 实测：首页左栏无「合集管理」入口；合集在作品管理页签内，
// 文章合集 /profile_v4/graphic/collections，视频合集如下 URL。
const VIDEO_COLLECTIONS_PAGE =
  'https://mp.toutiao.com/profile_v4/xigua/content-manage-collections?action=pSeriesManage';
const CONTENT_PAGE = 'https://mp.toutiao.com/profile_v4/manage/content/all';

async function openCollectionManage(page, sleep, waitForStable, dismissOverlays) {
  await page.goto(VIDEO_COLLECTIONS_PAGE, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await waitForStable(page);
  await sleep(2000, 3000);
  await dismissOverlays(page);
  const body = await page.evaluate(() => document.body.innerText).catch(() => '');
  if (!body.includes('合集')) {
    throw new Error('视频合集页未加载出合集内容。页面文本：'
      + body.replace(/\s+/g, ' ').slice(0, 300));
  }
}

async function withBrowser(opts, fn) {
  const { launchBrowser, closeBrowser, sleep, waitForStable, dismissOverlays } = await import('./browser.js');
  const { ensureLoggedIn } = await import('./auth-guard.js');
  const { context, page } = await launchBrowser(opts);
  try {
    await ensureLoggedIn(page);
    return await fn(page, { sleep, waitForStable, dismissOverlays });
  } finally {
    await closeBrowser(context);
  }
}

export async function listCollections(opts = {}) {
  return withBrowser(opts, async (page, h) => {
    // 接口路线（2026-12-13 实测）：在 mp 域内 fetch，带登录 cookie。
    await page.goto(CONTENT_PAGE, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await h.waitForStable(page);
    await h.sleep(1500, 2500);
    const raw = await page.evaluate(async () => {
      const uidMatch = document.body.innerHTML.match(/c\/user\/(\d+)/);
      const userId = uidMatch ? uidMatch[1] : '';
      const getJson = async (url) => {
        try {
          const r = await fetch(url, { credentials: 'include' });
          return await r.json().catch(() => null);
        } catch { return null; }
      };
      const video = await getJson(
        '/xigua/api/pSeries/GetAlbumInfoByMediaId/?params='
        + encodeURIComponent(JSON.stringify({ Offset: 0, SortType: 1 })));
      const graphic = userId ? await getJson(
        `/mp/fe_api/collection/list?user_id=${userId}&page_num=0&page_size=50`
        + '&need_sub_item_count=true&item_status_list=40,20,25,15,10,7,9') : null;
      return { video, graphic, userId };
    });
    if (!raw.video && !raw.graphic) {
      throw new Error('合集接口无响应（登录态可能失效，先 auth check）');
    }
    const collections = [
      ...parseVideoCollections(raw.video),
      ...parseGraphicCollections(raw.graphic),
    ];
    return {
      success: true,
      action: 'collection_list',
      collections,
      count: collections.length,
      source: 'api_live_verified_2026-12-13',
      note: 'item_count 为平台 AlbumItemNum 实数；0 表示合集为空（取自站外/仅我可见视频入集会被剥离）',
    };
  });
}

export async function createCollection(opts = {}) {
  const v = validateCollectionName(opts.name);
  if (!v.ok) throw new Error(`合集名不合法（${v.reason}）：须为 1-${MAX_COLLECTION_NAME_LENGTH} 字`);
  const cv = validateCoverOption(opts.cover);
  if (!cv.ok) throw new Error(`合集封面不合法（${cv.reason}）：须为存在的 jpg/png/webp 图片（推荐 1280x720）`);
  return withBrowser(opts, async (page, h) => {
    await openCollectionManage(page, h.sleep, h.waitForStable, h.dismissOverlays);
    // 幂等：已存在同名合集则直接返回，不重复创建
    let text = await page.evaluate(() => document.body.innerText).catch(() => '');
    if (findExactCollection(parseCollectionNames(text), v.name)) {
      return { success: true, action: 'collection_create', collection: { name: v.name, created: false, exists: true, cover: cv.cover, cover_applied: false, cover_note: cv.cover ? '合集已存在，幂等返回，未更新封面' : null } };
    }
    const createBtn = page.locator('text=新建合集').first();
    const altBtn = page.locator('text=创建合集').first();
    if (await createBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      await createBtn.click({ timeout: 10000 });
    } else if (await altBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await altBtn.click({ timeout: 10000 });
    } else {
      throw new Error('未找到「新建合集/创建合集」按钮（选择器未实测）');
    }
    await h.sleep(1000, 1500);
    const nameInput = page.locator('input[placeholder*="合集"]').first();
    if (!(await nameInput.isVisible({ timeout: 8000 }).catch(() => false))) {
      throw new Error('新建合集后未找到合集名输入框（选择器未实测）');
    }
    await nameInput.click({ force: true });
    await page.keyboard.type(v.name, { delay: 50 + Math.random() * 80 });
    if (opts.description) {
      const desc = page.locator('textarea[placeholder*="简介"], textarea[placeholder*="描述"]').first();
      if (await desc.isVisible({ timeout: 3000 }).catch(() => false)) {
        await desc.fill(String(opts.description).slice(0, 100)).catch(() => {});
      }
    }
    // 合集封面（--cover，推荐 1280x720）：找图片 file input 上传；
    // 选择器未经真实登录态实测，找不到明确抛错，不假报已设封面。
    let coverApplied = false;
    if (cv.cover) {
      const fileInput = page.locator('input[type="file"][accept*="image"], input[type="file"]').first();
      if (!(await fileInput.count().catch(() => 0))) {
        throw new Error('新建合集弹窗内未找到封面上传 input（选择器未实测），封面未设置，合集未创建');
      }
      await fileInput.setInputFiles(cv.cover);
      await h.sleep(1500, 2500);
      coverApplied = true;
    }
    const confirm = page.locator('button:has-text("确定"), button:has-text("创建"), button:has-text("保存")').last();
    await confirm.click({ timeout: 10000 });
    await h.sleep(2000, 3000);
    text = await page.evaluate(() => document.body.innerText).catch(() => '');
    if (!findExactCollection(parseCollectionNames(text), v.name)) {
      throw new Error(`合集创建后未在列表中确认到「${v.name}」，不假报成功`);
    }
    return { success: true, action: 'collection_create', collection: { name: v.name, created: true, exists: true, cover: cv.cover, cover_applied: coverApplied, cover_note: cv.cover ? '封面已提交上传（选择器未实测，以页面显示为准）' : null } };
  });
}

export async function addToCollection(opts = {}) {
  const v = validateCollectionName(opts.collection);
  if (!v.ok) throw new Error(`合集名不合法（${v.reason}）`);
  const itemIds = (opts.itemIds || []).map(String).filter(Boolean);
  if (!itemIds.length) throw new Error('collection add 需要至少一个作品 ID');
  return withBrowser(opts, async (page, h) => {
    await openCollectionManage(page, h.sleep, h.waitForStable, h.dismissOverlays);
    const item = page.locator(`text=${v.name}`).first();
    if (!(await item.isVisible({ timeout: 8000 }).catch(() => false))) {
      throw new Error(`合集不存在: ${v.name}（先 collection create）`);
    }
    await item.click({ timeout: 10000 });
    await h.sleep(2000, 3000);
    const added = [];
    const failed = [];
    for (const id of itemIds) {
      try {
        const addBtn = page.locator('text=添加作品').first();
        const altBtn = page.locator('text=添加视频').first();
        if (await addBtn.isVisible({ timeout: 5000 }).catch(() => false)) await addBtn.click({ timeout: 10000 });
        else if (await altBtn.isVisible({ timeout: 3000 }).catch(() => false)) await altBtn.click({ timeout: 10000 });
        else throw new Error('未找到「添加作品/添加视频」按钮（选择器未实测）');
        await h.sleep(1000, 1500);
        const search = page.locator('input[placeholder*="搜索"], input[placeholder*="作品"]').first();
        if (await search.isVisible({ timeout: 5000 }).catch(() => false)) {
          await search.click({ force: true });
          await page.keyboard.type(id, { delay: 40 + Math.random() * 60 });
          await h.sleep(1500, 2500);
        }
        const row = page.locator(`text=${id}`).first();
        if (!(await row.isVisible({ timeout: 8000 }).catch(() => false))) {
          throw new Error(`添加列表中未找到作品 ${id}（可能不具备合集资格，如取自站外 CanAddToAlbum=false）`);
        }
        await row.click({ timeout: 5000 });
        await h.sleep(500, 800);
        const confirm = page.locator('button:has-text("确定"), button:has-text("添加")').last();
        await confirm.click({ timeout: 10000 }).catch(() => {});
        await h.sleep(1500, 2500);
        // 核验：回到合集页文本里能看到该作品 ID 才算 added
        const text = await page.evaluate(() => document.body.innerText).catch(() => '');
        if (text.includes(id)) added.push(id);
        else failed.push({ item_id: id, reason: 'not_confirmed_in_dom' });
      } catch (err) {
        failed.push({ item_id: id, reason: err.message });
        await page.keyboard.press('Escape').catch(() => {});
      }
    }
    return {
      success: failed.length === 0,
      action: 'collection_add',
      collection: { name: v.name, bound: added.length > 0 },
      added,
      failed,
      note: 'added 仅含 DOM 核验通过的作品；取自站外视频可能被平台剥离，须以 collection list 核数为准',
    };
  });
}
