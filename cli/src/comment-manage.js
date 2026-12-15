import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchBrowser, closeBrowser, sleep, waitForStable, dismissOverlays, getAccountDir, getScreenshotDir } from './browser.js';
import { ensureLoggedIn } from './auth-guard.js';
import { buildContentUrl, commentBlockReason, normalizeMaxPages, searchOwnContent, CONTENT_TYPES } from './content-manage.js';

const COMMENT_PAGE = 'https://mp.toutiao.com/profile_v4/manage/comment/all';

/**
 * 获取评论列表（含子评论/回复）。
 * 优先 API 拦截；API 数据中已包含 reply_count。
 * 若指定 --with-replies，会逐条点击评论从右侧面板提取子评论。
 */
export async function listComments(opts) {
  const { context, page } = await launchBrowser(opts);
  try {
    await ensureLoggedIn(page);

    const apiData = [];
    page.on('response', async (response) => {
      try {
        const url = response.url();
        const ct = response.headers()['content-type'] || '';
        if (!ct.includes('json')) return;
        const json = await response.json();
        if (url.includes('comment') || json?.data?.comments || json?.data?.comment_list) {
          apiData.push(json);
        }
      } catch {}
    });

    await page.goto(COMMENT_PAGE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitForStable(page);
    await sleep(3000, 4000);
    await dismissOverlays(page);

    // 优先使用 API 数据
    const apiComments = apiData.flatMap(d => d?.data || []).filter(c => c.id_str);
    if (apiComments.length > 0) {
      const comments = apiComments.map(formatApiComment);

      // 如果需要获取子评论
      if (opts.withReplies) {
        for (let i = 0; i < comments.length; i++) {
          if (comments[i].replyCount > 0) {
            comments[i].replies = await extractRepliesForComment(page, i);
          }
        }
      }

      return { success: true, source: 'api_intercept', comments, count: comments.length };
    }

    // DOM 回退
    const comments = await extractCommentsFromDOM(page);
    return { success: true, source: 'dom_scrape', comments, count: comments.length };
  } finally {
    await closeBrowser(context);
  }
}

/**
 * 点赞评论。
 * 通过 commentId（精确 ID）或评论内容片段定位评论，点击「赞」按钮。
 */
export async function likeComment(opts) {
  const { context, page } = await launchBrowser(opts);
  try {
    await ensureLoggedIn(page);
    await page.goto(COMMENT_PAGE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitForStable(page);
    await sleep(2000, 3000);
    await dismissOverlays(page);

    // 找到目标评论所在的 .all-comment-item-wrap
    const items = await page.$$('.all-comment-item-wrap');
    let targetItem = null;
    for (const item of items) {
      const text = await item.evaluate(el => el.innerText);
      if (text.includes(opts.commentId)) {
        targetItem = item;
        break;
      }
    }

    // 索引回退
    if (!targetItem) {
      const idx = parseInt(opts.commentId);
      if (!isNaN(idx) && idx >= 1 && idx <= items.length) {
        targetItem = items[idx - 1];
      }
    }

    if (!targetItem) {
      return { success: false, error: `未找到评论 ${opts.commentId}` };
    }

    // 点击该评论内的「赞」按钮（.digg）
    const diggBtn = await targetItem.$('.digg');
    if (!diggBtn) {
      return { success: false, error: '未找到点赞按钮' };
    }

    // 记录点赞前状态
    const beforeText = await diggBtn.evaluate(el => el.innerText?.trim());
    await diggBtn.click();
    await sleep(1000, 1500);

    // 检查点赞后状态变化
    const afterText = await diggBtn.evaluate(el => el.innerText?.trim());
    const afterClass = await diggBtn.evaluate(el => el.className);
    const liked = afterText !== beforeText || afterClass.includes('active') || afterClass.includes('liked');

    return {
      success: true,
      action: 'liked',
      commentId: opts.commentId,
      before: beforeText,
      after: afterText,
      message: liked ? '点赞成功' : '点赞状态已切换（可能已取消赞）',
    };
  } finally {
    await closeBrowser(context);
  }
}

/**
 * 回复评论。
 * 流程：点击左侧评论 → 右侧面板展开 → 输入回复 → 点击发布。
 */
export async function replyComment(opts) {
  const { context, page } = await launchBrowser(opts);
  try {
    await ensureLoggedIn(page);

    const apiData = [];
    page.on('response', async (response) => {
      try {
        const url = response.url();
        const ct = response.headers()['content-type'] || '';
        if (!ct.includes('json')) return;
        const json = await response.json();
        if (url.includes('comment') && json?.data) {
          apiData.push(json);
        }
      } catch {}
    });

    await page.goto(COMMENT_PAGE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitForStable(page);
    await sleep(2000, 3000);
    await dismissOverlays(page);

    // 1. 在左侧列表找到目标评论并点击选中（打开右侧面板）
    const found = await selectComment(page, opts.commentId);
    if (!found) {
      return { success: false, error: `未找到评论 ${opts.commentId}，请确认评论 ID 正确` };
    }
    await sleep(1500, 2000);

    // 2. 在右侧面板中找到可见的回复输入框
    //    左侧每条评论内嵌的 textarea 是隐藏的，右侧面板的 textarea 才可见
    const allTextareas = await page.$$('textarea.byte-textarea');
    let visibleTextarea = null;
    for (const ta of allTextareas) {
      const visible = await ta.isVisible();
      if (visible) { visibleTextarea = ta; break; }
    }
    if (!visibleTextarea) {
      return { success: false, error: '未找到可见的回复输入框' };
    }

    await visibleTextarea.click();
    await sleep(300, 500);
    const replyText = opts.content.replace(/\\n/g, '\n');
    await page.keyboard.type(replyText, { delay: 50 + Math.random() * 80 });
    await sleep(500, 800);

    // 3. 找到可见的发布按钮并点击
    const allSubmitBtns = await page.$$('.reply-box-submit');
    let visibleSubmitBtn = null;
    for (const btn of allSubmitBtns) {
      const visible = await btn.isVisible();
      if (visible) { visibleSubmitBtn = btn; break; }
    }
    if (!visibleSubmitBtn) {
      return { success: false, error: '未找到发布按钮' };
    }

    await visibleSubmitBtn.click({ force: true });
    await sleep(2000, 3000);

    // 4. 检查是否发布成功（输入框被清空）
    const textareaValue = await visibleTextarea.evaluate(el => el.value);
    const replied = !textareaValue || textareaValue.trim() === '';

    return {
      success: replied,
      action: 'replied',
      commentId: opts.commentId,
      replyContent: opts.content,
      message: replied ? '回复成功' : '回复可能未成功，请检查页面',
    };
  } finally {
    await closeBrowser(context);
  }
}

// ── 内部辅助函数 ──

function formatApiComment(c) {
  return {
    id: c.id_str,
    author: c.user?.name || '',
    authorAvatar: c.user?.avatar_url || '',
    authorId: c.user?.id_str || '',
    isFan: c.user?.follow_status === 2,
    content: c.text || '',
    time: formatTimestamp(c.create_time),
    timestamp: c.create_time,
    diggCount: c.digg_count || 0,
    replyCount: c.reply_count || 0,
    location: c.publish_loc_info || '',
    articleTitle: c.article_info?.title?.substring(0, 60) || '',
    articleType: c.article_info?.article_type || '',
    articleUrl: c.article_info?.url || '',
    replies: [],
  };
}

function formatTimestamp(ts) {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * 点击选中指定评论。
 * 支持通过 commentId（精确 ID）或评论内容片段匹配。
 */
async function selectComment(page, commentId) {
  // 先尝试用 API 拦截到的数据与 DOM 顺序对应
  const items = await page.$$('.all-comment-item-wrap');
  if (!items.length) return false;

  for (const item of items) {
    const text = await item.evaluate(el => el.innerText);
    // 匹配评论 ID 或内容片段
    if (text.includes(commentId)) {
      await item.click();
      await sleep(500, 800);
      const isSelected = await item.evaluate(el => el.classList.contains('select'));
      if (isSelected) return true;
    }
  }

  // 如果是纯数字 ID，尝试通过 API 数据中的内容来匹配
  // commentId 可能是评论的 id_str，需要与 DOM 中的评论内容对应
  // 回退：通过索引（如 "1" 表示第一条）
  const idx = parseInt(commentId);
  if (!isNaN(idx) && idx >= 1 && idx <= items.length) {
    await items[idx - 1].click();
    await sleep(500, 800);
    return true;
  }

  return false;
}

/**
 * 从右侧面板提取指定评论的子评论（回复）。
 * 需要先点击左侧第 index 条评论。
 */
async function extractRepliesForComment(page, index) {
  const items = await page.$$('.all-comment-item-wrap');
  if (index >= items.length) return [];

  await items[index].click();
  await sleep(1500, 2000);

  return page.evaluate(() => {
    const replies = [];
    const subItems = document.querySelectorAll('.sub-comment-item');
    for (const item of subItems) {
      const author = item.querySelector('.sub-comment-item-title a')?.textContent?.trim() || '';
      const avatar = item.querySelector('.sub-comment-item-avatar img')?.src || '';
      // 提取时间
      let time = '';
      const allSpans = item.querySelectorAll('span, div');
      for (const s of allSpans) {
        if (s.children.length === 0 && /^\d{2}-\d{2}\s\d{2}:\d{2}$/.test(s.textContent?.trim())) {
          time = s.textContent.trim();
          break;
        }
      }
      // 提取内容：用完整文本减去已知部分
      const fullText = item.innerText?.trim() || '';
      const noise = [author, time, '删除', '回复', '赞'];
      let content = fullText;
      for (const n of noise) {
        if (n) content = content.replace(n, '');
      }
      content = content.replace(/\n+/g, ' ').trim();
      if (content) {
        replies.push({ author, avatar, content, time });
      }
    }
    return replies;
  });
}

async function extractCommentsFromDOM(page) {
  return page.evaluate(() => {
    const results = [];
    const seen = new Set();
    const items = document.querySelectorAll('.all-comment-item-wrap');

    for (const wrap of items) {
      const item = wrap.querySelector('.comment-item');
      if (!item) continue;

      const author = item.querySelector('.comment-item-title')?.textContent?.trim() || '';
      const content = item.querySelector('.comment-item-content')?.textContent?.trim() || '';
      const time = item.querySelector('.comment-item-timer')?.textContent?.trim() || '';
      const articleEl = item.querySelector('.comment-item-header-extra-title');
      const articleTitle = articleEl?.textContent?.trim()?.substring(0, 60) || '';
      const articleUrl = articleEl?.href || '';

      if (!content || seen.has(content)) continue;
      seen.add(content);
      results.push({ author, content, time, articleTitle, articleUrl });
    }
    return results;
  });
}

// ── comment post：一级自评/抢沙发（CLI v0.3.6）───────────────────────
// 依据 2026-12-15 Gemini 分享建议，经仓库实况核对后实施：此前 comment
// 命令组只有 list/reply/like，reply 依赖 selectComment() 先选中已有评论，
// 无法在自己作品下发一级评论。post 独立于 publish（发布后有审核延迟，
// 不强耦合自动自评）。走前台页面浏览器自动化，绝不用 browserFetch()
// 伪造发评接口（a_bogus/_signature 签名与风控）。
// 联调状态（2026-12-15 真实登录态 dry-run，未真实发表任何评论）：
// 视频页已 live 验证——评论按钮 .video-action-button.comment 点开
// .ttp-comment-wrapper 抽屉，输入框 div.comment-textarea
// [contenteditable=true]（占位「说点什么吧...」），提交
// button.submit-btn（未填时 class 含 disable），列表 ul.comment-list。
// 图文/微头条页与发评接口字段仍未验证，首次使用先 --dry-run。

/**
 * 评论字数保守上限。仓库与平台已知资料无确据，2026-12-15 dry-run
 * 联调未真实提交、未触达上限；取 500 字保守值前置拦截。
 */
export const MAX_COMMENT_LENGTH = 500;

/** 一级评论输入框选择器（按优先级排序，覆盖图文/微头条/视频，未实测）。 */
export const COMMENT_INPUT_SELECTORS = [
  // 2026-12-15 视频页实测：抽屉内 contenteditable div，非 textarea
  '.ttp-comment-wrapper .comment-textarea[contenteditable="true"]',
  '.comment-textarea[contenteditable="true"]',
  '.ttp-comment-wrapper textarea',
  '[class*="comment"] textarea',
  'textarea[placeholder*="评论"]',
  '[class*="comment"] [contenteditable="true"]',
  '[contenteditable="true"][data-placeholder*="评论"]',
  '[contenteditable="true"]',
];

/** 评论提交按钮选择器（按优先级排序，未实测）；另有文本回退（评论/发布/发送）。 */
export const COMMENT_SUBMIT_SELECTORS = [
  // 2026-12-15 视频页实测：button.submit-btn，未填时 class 含 disable
  '.ttp-comment-wrapper .submit-btn',
  '.ttp-comment-input .submit-btn',
  '.ttp-comment-wrapper [class*="submit"]',
  '[class*="comment"] [class*="submit"]',
  '[class*="comment"] button[class*="primary"]',
  '[class*="comment"] button',
];

/** 打开评论区入口（视频页实测 .video-action-button.comment 点开抽屉）。 */
export const COMMENT_OPEN_SELECTORS = [
  '.video-action-button.comment',
  'button[class*="comment"]',
];

/**
 * 响应捕获窗口（Gemini 2026-12-16 复查收口）：只在 begin()..end()
 * 之间接受 POST 响应。post 在点击提交时 begin，delete 在点击删除
 * 前 begin、确认后 end（刷新复查前已关闭），页面加载/刷新阶段含
 * comment 的 POST 不混入提交/删除响应判断。
 */
export function createCaptureWindow() {
  let capturing = false;
  return {
    begin() { capturing = true; },
    end() { capturing = false; },
    accepts() { return capturing; },
  };
}

/** 提交按钮 class 是否表示禁用（实测 class=submit-btn disable，非 disabled 属性）。 */
export function submitDisabledFromClass(className) {
  return /(^|\s)(disable|disabled|is-disabled)(\s|$)/.test(String(className || ''));
}

const LOGIN_PROMPT_PATTERNS = ['登录后评论', '登录后发表', '请先登录', '登录后参与讨论'];
const RISK_PROMPT_PATTERNS = ['滑块', '验证码', '安全验证', '操作频繁', '访问过于频繁', '请完成验证'];

/** 页面文本是否含未登录提示（www 域可能掉登录态）。 */
export function detectLoginPrompt(text) {
  const s = String(text || '');
  return LOGIN_PROMPT_PATTERNS.some((p) => s.includes(p));
}

/** 页面文本是否含风控/验证提示。 */
export function detectRiskPrompt(text) {
  const s = String(text || '');
  return RISK_PROMPT_PATTERNS.some((p) => s.includes(p));
}

/**
 * 支持范围（用户 2026-12-16 定）：comment post/delete 现阶段仅支持
 * 视频作品、纯文字评论；图文/微头条作品暂不支持（非待实测，待用户
 * 决定再开），入口快速失败，不尝试未验证选择器。
 * 返回拒绝原因或 null（纯函数，--article-id 解析结果亦用此判定）。
 */
export function unsupportedCommentTypeReason(item = {}) {
  const type = item.type || null;
  if (type === 'video') return null;
  if (type === 'article' || type === 'weitoutiao') {
    return `暂不支持${type === 'article' ? '图文' : '微头条'}作品评论，仅支持视频作品`;
  }
  if (/toutiao\.com\/video\//.test(item.url || '')) return null;
  return '无法确认作品为视频类型，暂不支持评论，仅支持视频作品';
}

/**
 * 校验 comment post 参数（纯函数）。
 * --article-id 与 --url 二选一必填、互斥；--content 必填非空且
 * ≤MAX_COMMENT_LENGTH；--type 仅 article-id 兜底拼 URL 时用。
 */
export function validateCommentPostOpts(opts = {}) {
  const articleId = opts.articleId != null && String(opts.articleId).trim() !== ''
    ? String(opts.articleId).trim() : null;
  const url = opts.url != null && String(opts.url).trim() !== '' ? String(opts.url).trim() : null;
  if (articleId && url) return { ok: false, reason: 'article_id_and_url_conflict' };
  if (!articleId && !url) return { ok: false, reason: 'article_id_or_url_required' };

  const content = typeof opts.content === 'string' ? opts.content : '';
  if (!content.trim()) return { ok: false, reason: 'content_required' };
  if ([...content].length > MAX_COMMENT_LENGTH) return { ok: false, reason: 'content_too_long' };

  let type = opts.type != null && String(opts.type).trim() !== '' ? String(opts.type).trim() : null;
  if (type && !CONTENT_TYPES.includes(type)) return { ok: false, reason: 'bad_type' };
  if (type && type !== 'video') return { ok: false, reason: 'unsupported_content_type' };

  let parsedId = articleId;
  if (url) {
    let u;
    try { u = new URL(url); } catch { return { ok: false, reason: 'url_invalid' }; }
    if (!/(^|\.)toutiao\.com$/.test(u.hostname)) return { ok: false, reason: 'url_not_toutiao' };
    const m = u.pathname.match(/\/(article|video|w)\/(\d+)/);
    if (m) {
      parsedId = m[2];
      if (!type) type = m[1] === 'w' ? 'weitoutiao' : m[1];
    }
    if (type !== 'video') return { ok: false, reason: 'unsupported_content_type' };
  }
  return { ok: true, articleId: parsedId, url, type, content, maxPages: normalizeMaxPages(opts.maxPages) };
}

/**
 * 解析发评接口响应（纯函数，字段未经真实登录态验证，防御式多形状）。
 * 业务成功（err_no/errno/code===0 或 message==='success'）才 ok；
 * commentId 拿不到显式 null，永不编造。
 */
export function parseCommentPostResponse(json) {
  if (!json || typeof json !== 'object') return { ok: false, commentId: null, reason: 'empty_response' };
  const code = json.err_no ?? json.errno ?? json.code ?? json.status_code;
  const message = String(json.message ?? json.msg ?? '');
  const hasBusinessField = code !== undefined || message !== '';
  if (!hasBusinessField) return { ok: false, commentId: null, reason: 'no_business_field' };
  const ok = code === 0 || code === '0' || message === 'success';
  if (!ok) {
    return { ok: false, commentId: null, reason: `api_error code=${code ?? ''} message=${message}`.trim() };
  }
  const idRaw = json.data?.comment_id ?? json.data?.commentId ?? json.data?.id_str
    ?? json.data?.comment?.id_str ?? json.data?.comment?.comment_id
    ?? json.comment_id ?? json.id_str ?? null;
  return { ok: true, commentId: idRaw == null || idRaw === '' ? null : String(idRaw), reason: null };
}

/** 归属核验：meta userId 与详情页作者 ID 一致才 verified；不一致 mismatch。 */
export function compareOwnership(metaUserId, pageAuthorId) {
  const a = metaUserId ? String(metaUserId) : '';
  const b = pageAuthorId ? String(pageAuthorId) : '';
  if (!a || !b) return { verified: false, mismatch: false };
  return a === b ? { verified: true, mismatch: false } : { verified: false, mismatch: true };
}

/**
 * DOM 核验：输入框已清空且评论区含刚发文本才通过。
 * 2026-12-16 真发回归：只看「首条」选择器命中了评论抽屉头部等
 * 非评论元素，评论实际已发表却误报未核验。故扫描评论区全部条目
 * 文本（commentListText），首条文本仅作兼容回退。
 */
export function evaluateDomVerification({ inputValue, firstCommentText, commentListText, content } = {}) {
  const cleared = !inputValue || String(inputValue).trim() === '';
  // 评论区 innerText 会按版面折行插入换行，比较前去全部空白
  const normalize = (s) => String(s || '').replace(/\s+/g, '');
  const snippet = normalize(content).slice(0, 20);
  if (!cleared || !snippet) return false;
  const haystack = normalize(`${commentListText || ''}\n${firstCommentText || ''}`);
  return haystack.includes(snippet);
}

/**
 * comment post 回执（诚实契约，沿用 v0.3.5 精神）：字段恒齐全；
 * commentId 拿不到显式 null；comment_verified 只在 API/DOM 核验通过
 * 时 true；dry-run 明确标注未提交。success 仅当已核验或 dry-run 定位成功。
 */
export function buildCommentPostReceipt({
  articleId = null, url = null, type = null, commentId = null,
  commentVerified = false, verificationMethod = 'none', verificationReason = null,
  ownershipVerified = false, dryRun = false, submitted = false, extra = {},
} = {}) {
  const success = dryRun ? true : Boolean(commentVerified);
  let message;
  if (dryRun) message = 'dry-run：已定位评论框并验证登录态/归属，未提交评论';
  else if (commentVerified) message = '一级评论已发表并核验通过';
  else message = '评论已提交但未能核验（comment_verified=false）；不要重复提交以免重复评论，请到作品页人工确认';
  return {
    success,
    action: 'comment_post',
    articleId: articleId ?? null,
    url: url ?? null,
    type: type ?? null,
    commentId: commentId ?? null,
    comment_verified: Boolean(commentVerified),
    verification: { method: verificationMethod, reason: verificationReason ?? null },
    ownership_verified: Boolean(ownershipVerified),
    dry_run: Boolean(dryRun),
    submitted: Boolean(submitted),
    message,
    ...extra,
  };
}

function readAccountMeta(account) {
  try {
    const metaPath = join(getAccountDir(account), 'meta.json');
    if (!existsSync(metaPath)) return { userId: '', username: '' };
    const meta = JSON.parse(readFileSync(metaPath, 'utf-8'));
    return { userId: meta.userId ? String(meta.userId) : '', username: meta.username || '' };
  } catch { return { userId: '', username: '' }; }
}

async function screenshotForError(page, account, tag) {
  try {
    const dir = getScreenshotDir(account);
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `comment-post-${tag}-${new Date().toISOString().replace(/[:.]/g, '-')}.png`);
    await page.screenshot({ path: file });
    return file;
  } catch { return null; }
}

async function findCommentInput(page) {
  for (const selector of COMMENT_INPUT_SELECTORS) {
    const els = await page.$$(selector).catch(() => []);
    for (const el of els) {
      if (await el.isVisible().catch(() => false)) return { el, selector };
    }
  }
  return null;
}

/**
 * 填入评论内容。实测（2026-12-15 视频页）：insertText 整段插入后
 * 文本在框内但提交按钮仍 disable（未触发框架的输入监听），补一个
 * 真实按键（空格+退格）后 disable 解除。逐字 type 中文有丢字风险，
 * 故 insertText + 按键唤醒。
 */
async function fillCommentInput(page, content) {
  await page.keyboard.insertText(content);
  await sleep(300, 500);
  await page.keyboard.type(' ', { delay: 60 });
  await page.keyboard.press('Backspace');
  await sleep(300, 500);
}

async function findSubmitButton(page) {
  for (const selector of COMMENT_SUBMIT_SELECTORS) {
    const els = await page.$$(selector).catch(() => []);
    for (const el of els) {
      if (!await el.isVisible().catch(() => false)) continue;
      const text = (await el.evaluate((n) => n.innerText || n.textContent || '').catch(() => '')).trim();
      if (/^(评论|发布|发送)$/.test(text) || selector.includes('submit')) {
        const disabled = await el.evaluate(
          (n) => n.disabled === true || n.getAttribute('aria-disabled') === 'true'
            || /(^|\s)(disable|disabled|is-disabled)(\s|$)/.test(n.className || ''),
        ).catch(() => false);
        return { el, selector, text, disabled };
      }
    }
  }
  return null;
}

/**
 * 在自己已发布作品下发一级评论（自评/抢沙发）。
 * --article-id（推荐）：经自己作品列表解析精确前台 URL 与状态，
 *   审核中/草稿/未通过/仅我可见快速失败；列表找不到时可用 --type 兜底拼 URL。
 * --url：校验 toutiao.com 域名；meta.json 有 userId 且详情页作者 ID
 *   可提取时核验归属，不一致拒绝；无法核验如实 ownership_verified=false。
 * --dry-run：走到定位评论框+验证登录态/归属即停，不提交。
 * 双重核验：优先发评接口拦截，DOM 回退（输入框清空+首条含刚发文本）。
 */
export async function postComment(opts = {}) {
  const v = validateCommentPostOpts(opts);
  if (!v.ok) {
    const hints = {
      article_id_and_url_conflict: '--article-id 与 --url 只能二选一',
      article_id_or_url_required: '必须提供 --article-id（推荐）或 --url 之一',
      content_required: '--content 必填且不能为空',
      content_too_long: `--content 超过保守上限 ${MAX_COMMENT_LENGTH} 字（平台上限未经真实登录态验证）`,
      bad_type: '--type 只能是 article|video|weitoutiao',
      unsupported_content_type: '暂不支持图文/微头条作品评论，仅支持视频作品（纯文字评论）',
      url_invalid: '--url 不是合法 URL',
      url_not_toutiao: '--url 必须是 toutiao.com 域名',
    };
    throw new Error(`comment post 参数不合法（${v.reason}）：${hints[v.reason] || ''}`);
  }
  const dryRun = Boolean(opts.dryRun);
  const content = v.content.replace(/\\n/g, '\n');

  const { context, page } = await launchBrowser(opts);
  try {
    await ensureLoggedIn(page);

    let targetUrl = v.url;
    let type = v.type;
    let ownershipVerified = false;
    let ownStatus = null;
    let ownSearchPages = null;

    if (!targetUrl) {
      const searched = await searchOwnContent(page, v.articleId, { maxPages: v.maxPages });
      ownSearchPages = searched.pagesSearched;
      const own = searched.item;
      if (own) {
        const unsupported = unsupportedCommentTypeReason(own);
        if (unsupported) throw new Error(`${unsupported}（articleId=${v.articleId}，type=${own.type}）`);
        ownStatus = own.status;
        const blocked = commentBlockReason(own);
        if (blocked) throw new Error(`不能对该作品发一级评论：${blocked}（articleId=${v.articleId}）`);
        type = type || (own.type !== 'unknown' ? own.type : null);
        targetUrl = own.url || buildContentUrl(type, v.articleId);
        ownershipVerified = true; // 来自自己作品列表
        if (!targetUrl) {
          throw new Error(`作品 ${v.articleId} 在自己列表中但无法确定前台 URL（type=${own.type}），请用 --url 直接指定`);
        }
      } else if (type) {
        targetUrl = buildContentUrl(type, v.articleId);
        // 列表未找到、靠 --type 兜底拼 URL：归属未核验，如实标注
      } else {
        throw new Error(`未在自己作品列表前 ${searched.pagesSearched} 页找到 ${v.articleId}（${searched.stopReason}）；请确认 ID，或加大 --max-pages（上限 20），或加 --type <article|video|weitoutiao> 兜底拼 URL，或改用 --url`);
      }
    }

    // 导航前注册发评接口拦截（只监听页面自身发出的请求，不伪造接口）。
    // 2026-12-16 真发：评论实际发表成功但未捕获到含 comment 的 POST
    // JSON 响应，端点形态未明。故同时记录提交后所有 POST 的路径名
    // （仅 pathname，不含查询串/凭据）作诊断，供回执排查。
    const postResponses = [];
    const postPathsSeen = [];
    const captureWindow = createCaptureWindow();
    page.on('response', async (response) => {
      try {
        if (!captureWindow.accepts()) return;
        const req = response.request();
        if (req.method() !== 'POST') return;
        let pathname = '';
        try { pathname = new URL(response.url()).pathname; } catch {}
        if (pathname && postPathsSeen.length < 20) {
          postPathsSeen.push(pathname);
        }
        if (!response.url().includes('comment')) return;
        // 实测 delete 端点 /browser/2/comment/v1/delete_comment/ 响应
        // 未被 json content-type 过滤捕获；改读文本自行 JSON.parse
        const text = await response.text().catch(() => '');
        try { postResponses.push({ pathname, json: JSON.parse(text) }); } catch {}
      } catch {}
    });

    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitForStable(page);
    await sleep(1500, 2500);
    await dismissOverlays(page);

    const bodyText = await page.evaluate(() => document.body?.innerText || '').catch(() => '');
    if (detectRiskPrompt(bodyText)) {
      const shot = await screenshotForError(page, opts.account, 'risk');
      throw new Error(`页面出现风控/验证提示，已停止${shot ? `，截图：${shot}` : ''}；请去掉 --headless 手动过验证后重试`);
    }
    if (detectLoginPrompt(bodyText)) {
      const shot = await screenshotForError(page, opts.account, 'login');
      throw new Error(`前台页面未登录（www 域登录态可能已掉）${shot ? `，截图：${shot}` : ''}；请先 toutiao-ops auth check / auth login 后重试`);
    }

    // --url 路径归属核验（article-id 路径已由自己作品列表核验）
    let ownershipMethod = ownershipVerified ? 'own_content_list' : null;
    if (v.url) {
      const meta = readAccountMeta(opts.account);
      const pageAuthor = await page.evaluate(() => {
        const sels = [
          '[class*="author"] a[href*="/c/user/"]', '[class*="author"] a[href*="/user/"]',
          '.article-meta a[href*="/c/user/"]', '[class*="user-info"] a[href*="/c/user/"]',
        ];
        let id = '';
        for (const sel of sels) {
          const a = document.querySelector(sel);
          const m = (a?.getAttribute('href') || '').match(/user\/(\d+)/);
          if (m) { id = m[1]; break; }
        }
        // 视频页实测（2026-12-15）：作者链接为 /c/user/token/... 无数字 ID，
        // 昵称在 .author-name；数字 ID 拿不到时用昵称与 meta.username 比对。
        const name = document.querySelector('.author-name')?.textContent?.trim() || '';
        return { id, name };
      }).catch(() => ({ id: '', name: '' }));
      const own = compareOwnership(meta.userId, pageAuthor.id);
      if (own.mismatch) {
        throw new Error(`详情页作者 ID 与当前账号 userId 不一致，拒绝评论（防误评他人作品）：${targetUrl}`);
      }
      if (own.verified) {
        ownershipVerified = true;
        ownershipMethod = 'author_id';
      } else if (meta.username && pageAuthor.name && meta.username === pageAuthor.name) {
        // 昵称一致弱于 ID 一致（可能重名），方法如实标注
        ownershipVerified = true;
        ownershipMethod = 'author_name';
      }
    }

    // 滚动触发评论区懒加载
    await page.evaluate(async () => {
      const commentEl = document.querySelector('[class*="comment"]');
      if (commentEl) commentEl.scrollIntoView({ block: 'center' });
      else window.scrollTo(0, document.body.scrollHeight);
    }).catch(() => {});
    await sleep(1000, 1800);
    await dismissOverlays(page);

    let found = await findCommentInput(page);
    if (!found) {
      // 视频页实测：先点评论按钮打开评论抽屉，输入框才出现
      for (const sel of COMMENT_OPEN_SELECTORS) {
        const btn = await page.$(sel).catch(() => null);
        if (btn && await btn.isVisible().catch(() => false)) {
          await btn.click().catch(() => {});
          await sleep(1500, 2500);
          found = await findCommentInput(page);
          if (found) break;
        }
      }
    }
    if (!found) {
      // 折叠态评论框：先点「写评论/说点什么」占位再找输入框
      const clicked = await page.evaluate(() => {
        const els = document.querySelectorAll('[class*="comment"] *, div, span');
        for (const el of els) {
          const t = (el.textContent || '').trim();
          if (/^(写下你的评论|说点什么|写评论|发表评论)/.test(t) && el.children.length === 0) {
            el.click();
            return true;
          }
        }
        return false;
      }).catch(() => false);
      if (clicked) {
        await sleep(800, 1200);
        found = await findCommentInput(page);
      }
    }
    if (!found) {
      const shot = await screenshotForError(page, opts.account, 'no-input');
      throw new Error(`未定位到一级评论输入框（选择器未经真实登录态联调验证）${shot ? `，截图：${shot}` : ''}；请去掉 --headless 人工确认评论区形态后回填选择器`);
    }

    if (dryRun) {
      // 试填后清空，验证输入框可聚焦、提交按钮 disabled 可解除；绝不提交
      let submitEnabledAfterFill = null;
      try {
        await found.el.click();
        await sleep(300, 500);
        await fillCommentInput(page, content);
        const submitProbe = await findSubmitButton(page);
        submitEnabledAfterFill = submitProbe ? !submitProbe.disabled : null;
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Backspace');
        await sleep(300, 500);
      } catch {}
      return buildCommentPostReceipt({
        articleId: v.articleId, url: targetUrl, type,
        commentId: null, commentVerified: false, verificationMethod: 'none',
        verificationReason: 'dry_run_not_submitted',
        ownershipVerified, dryRun: true, submitted: false,
        extra: {
          input_selector: found.selector, own_status: ownStatus, own_search_pages: ownSearchPages,
          ownership_method: ownershipMethod,
          submit_enabled_after_fill: submitEnabledAfterFill,
        },
      });
    }

    // 中文输入：聚焦后 insertText 整段插入 + 按键唤醒（见 fillCommentInput）
    await found.el.click();
    await sleep(300, 500);
    await fillCommentInput(page, content);

    const submit = await findSubmitButton(page);
    if (!submit) {
      const shot = await screenshotForError(page, opts.account, 'no-submit');
      throw new Error(`未定位到评论发布按钮（选择器未经真实登录态联调验证），未提交${shot ? `，截图：${shot}` : ''}`);
    }
    if (submit.disabled) {
      const shot = await screenshotForError(page, opts.account, 'submit-disabled');
      throw new Error(`评论发布按钮仍为 disabled（内容可能未被页面接受），未提交${shot ? `，截图：${shot}` : ''}`);
    }

    captureWindow.begin();
    await submit.el.click();
    // 等发评接口响应（最多约 8 秒）
    let apiResult = null;
    let apiPath = null;
    for (let i = 0; i < 16 && !apiResult; i++) {
      await sleep(500, 500);
      for (const { pathname, json } of postResponses) {
        const parsed = parseCommentPostResponse(json);
        if (parsed.ok || parsed.reason?.startsWith('api_error')) {
          apiResult = parsed;
          apiPath = pathname;
          break;
        }
      }
    }
    if (apiResult && !apiResult.ok) {
      const shot = await screenshotForError(page, opts.account, 'api-error');
      throw new Error(`发评接口返回失败（${apiResult.reason}）${shot ? `，截图：${shot}` : ''}；如为风控请去掉 --headless 手动过验证`);
    }
    if (apiResult?.ok) {
      return buildCommentPostReceipt({
        articleId: v.articleId, url: targetUrl, type,
        commentId: apiResult.commentId, commentVerified: true,
        verificationMethod: 'api', ownershipVerified,
        dryRun: false, submitted: true,
        extra: { own_status: ownStatus, own_search_pages: ownSearchPages, ownership_method: ownershipMethod, api_path: apiPath },
      });
    }

    // DOM 回退核验：输入框清空 + 评论区全部条目中出现刚发文本
    // （2026-12-16 真发回归：只看首条会命中抽屉头部误报未核验）
    await sleep(1000, 1500);
    const domState = await page.evaluate((selectors) => {
      let inputValue = '';
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el) { inputValue = el.value ?? el.textContent ?? ''; break; }
      }
      const wrapper = document.querySelector('.ttp-comment-wrapper');
      const list = document.querySelector('ul.comment-list, [class*="comment-list"]');
      return {
        inputValue,
        firstCommentText: list?.firstElementChild?.innerText || '',
        commentListText: list?.innerText || wrapper?.innerText || '',
      };
    }, COMMENT_INPUT_SELECTORS).catch(() => ({ inputValue: '', firstCommentText: '', commentListText: '' }));
    const domOk = evaluateDomVerification({ ...domState, content });
    const shot = domOk ? null : await screenshotForError(page, opts.account, 'unverified');
    return buildCommentPostReceipt({
      articleId: v.articleId, url: targetUrl, type,
      commentId: null, commentVerified: domOk,
      verificationMethod: domOk ? 'dom' : 'none',
      verificationReason: domOk ? null : 'no_api_or_dom_evidence',
      ownershipVerified, dryRun: false, submitted: true,
      extra: {
        own_status: ownStatus, own_search_pages: ownSearchPages, ownership_method: ownershipMethod,
        api_responses_seen: postResponses.length,
        api_response_fields: postResponses.map(({ json }) => Object.keys(json || {})),
        post_paths_seen: postPathsSeen,
        ...(shot ? { screenshot: shot } : {}),
      },
    });
  } finally {
    await closeBrowser(context);
  }
}

// ── comment delete：一级自评删除（CLI v0.3.7）──────────────────────
// post 的对称清理能力（2026-12-16 真发测试评论闭环时补齐）：走前台
// 评论区该评论的「删除」入口 + 确认弹窗，只删作者为自己且文本含
// 指定片段（或 commentId 一致）的唯一一条；多条命中/作者不一致拒绝。
// deleted 只在删除后标记文本消失（刷新后复查）时 true，绝不假报。

/**
 * 校验 comment delete 参数（纯函数）。
 * --url 必填且须 toutiao.com；--comment-id 与 --content 二选一互斥。
 */
export function validateCommentDeleteOpts(opts = {}) {
  const url = opts.url != null && String(opts.url).trim() !== '' ? String(opts.url).trim() : null;
  if (!url) return { ok: false, reason: 'url_required' };
  let u;
  try { u = new URL(url); } catch { return { ok: false, reason: 'url_invalid' }; }
  if (!/(^|\.)toutiao\.com$/.test(u.hostname)) return { ok: false, reason: 'url_not_toutiao' };

  const commentId = opts.commentId != null && String(opts.commentId).trim() !== ''
    ? String(opts.commentId).trim() : null;
  const content = opts.content != null && String(opts.content).trim() !== ''
    ? String(opts.content).trim() : null;
  if (commentId && content) return { ok: false, reason: 'comment_id_and_content_conflict' };
  if (!commentId && !content) return { ok: false, reason: 'comment_id_or_content_required' };

  let articleId = null;
  let type = null;
  const m = u.pathname.match(/\/(article|video|w)\/(\d+)/);
  if (m) {
    articleId = m[2];
    type = m[1] === 'w' ? 'weitoutiao' : m[1];
  }
  if (type !== 'video') return { ok: false, reason: 'unsupported_content_type' };
  return { ok: true, url, articleId, type, commentId, content };
}

/**
 * 在评论候选中匹配唯一可删目标（纯函数，防误删）。
 * candidates: [{ text, author, id }]；片段命中（或 id 一致）且作者
 * 与 selfName 一致才可删；多条命中/作者不一致/作者未知均拒绝。
 */
export function matchDeleteCandidate(candidates = [], { commentId = null, content = null, selfName = '' } = {}) {
  const hits = [];
  candidates.forEach((c, index) => {
    const byId = commentId && c.id && String(c.id) === String(commentId);
    const byContent = content && String(c.text || '').includes(content);
    if (byId || byContent) hits.push({ ...c, index });
  });
  if (hits.length === 0) return { ok: false, reason: 'not_found' };
  if (hits.length > 1) return { ok: false, reason: 'multiple_matches', count: hits.length };
  const hit = hits[0];
  if (selfName) {
    if (!hit.author) return { ok: false, reason: 'author_unverified', index: hit.index };
    if (hit.author !== selfName) return { ok: false, reason: 'author_mismatch', index: hit.index };
  }
  return { ok: true, index: hit.index, candidate: hit };
}

/**
 * comment delete 回执（诚实契约）：deleted 只在删除后标记消失核验
 * 通过时 true；dry-run 明确标注未删除。success 仅当已删或 dry-run 定位成功。
 */
export function buildCommentDeleteReceipt({
  articleId = null, url = null, type = null, commentId = null, content = null,
  deleted = false, dryRun = false, verificationMethod = 'none',
  verificationReason = null, extra = {},
} = {}) {
  const success = dryRun ? true : Boolean(deleted);
  let message;
  if (dryRun) message = 'dry-run：已定位目标评论，未删除';
  else if (deleted) message = '评论已删除并核验标记消失';
  else message = '评论未能确认删除（deleted=false），请到作品页人工确认';
  return {
    success,
    action: 'comment_delete',
    articleId: articleId ?? null,
    url: url ?? null,
    type: type ?? null,
    commentId: commentId ?? null,
    content: content ?? null,
    deleted: Boolean(deleted),
    verification: { method: verificationMethod, reason: verificationReason ?? null },
    dry_run: Boolean(dryRun),
    message,
    ...extra,
  };
}

/**
 * 从前台评论区提取可删候选：以「删除」入口为锚点向上找评论条目
 * 容器（条目文本含作者/内容/时间/删除）。作者取条目首行文本。
 * 返回 [{ text, author, id, hasDelete }]，顺序与页面一致；
 * 点击删除时按同序 index 重新定位，避免元素句柄失效。
 */
async function extractDeleteCandidates(page) {
  return page.evaluate(() => {
    const root = document.querySelector('.ttp-comment-wrapper') || document;
    const deleteEls = [...root.querySelectorAll('span, a, button, div')]
      .filter((el) => el.children.length === 0 && (el.textContent || '').trim() === '删除');
    const candidates = [];
    const seen = new Set();
    for (const del of deleteEls) {
      // 向上找单条评论容器：直到 LI/条目 class，或父级会吞入
      // 多条评论（多个「删除」）/评论输入框为止（2026-12-16 实测：
      // 只找含「回复」的最近祖先会停在页脚行，拿不到作者与正文）
      let item = del;
      for (let depth = 0; depth < 10 && item.parentElement; depth++) {
        const parent = item.parentElement;
        if (parent === root || parent.tagName === 'UL') break;
        const parentText = parent.innerText || '';
        if (parentText.includes('说点什么')) break;
        const parentDeletes = [...parent.querySelectorAll('span, a, button, div')]
          .filter((el) => el.children.length === 0 && (el.textContent || '').trim() === '删除');
        if (parentDeletes.length > 1) break;
        item = parent;
        if (item.tagName === 'LI' || /comment-item|commentItem/.test(item.className || '')) break;
      }
      const text = (item.innerText || '').trim();
      if (!text || seen.has(item)) continue;
      seen.add(item);
      // 首行可能是「昵称 赞」（同行右侧点赞），取首个词元为昵称
      const author = (text.split('\n').map((s) => s.trim()).filter(Boolean)[0] || '')
        .split(/\s+/)[0] || '';
      const idAttr = item.getAttribute('data-comment-id') || item.getAttribute('data-id')
        || item.querySelector('[data-comment-id]')?.getAttribute('data-comment-id') || null;
      candidates.push({ text, author, id: idAttr, hasDelete: true });
    }
    return candidates;
  }).catch(() => []);
}

async function clickDeleteAtIndex(page, index) {
  return page.evaluate((idx) => {
    const root = document.querySelector('.ttp-comment-wrapper') || document;
    const deleteEls = [...root.querySelectorAll('span, a, button, div')]
      .filter((el) => el.children.length === 0 && (el.textContent || '').trim() === '删除');
    // 与 extractDeleteCandidates 同序去重（同一条目容器只计一次）
    const items = [];
    const seen = new Set();
    for (const del of deleteEls) {
      let item = del;
      for (let depth = 0; depth < 10 && item.parentElement; depth++) {
        const parent = item.parentElement;
        if (parent === root || parent.tagName === 'UL') break;
        const parentText = parent.innerText || '';
        if (parentText.includes('说点什么')) break;
        const parentDeletes = [...parent.querySelectorAll('span, a, button, div')]
          .filter((el) => el.children.length === 0 && (el.textContent || '').trim() === '删除');
        if (parentDeletes.length > 1) break;
        item = parent;
        if (item.tagName === 'LI' || /comment-item|commentItem/.test(item.className || '')) break;
      }
      if (seen.has(item)) continue;
      seen.add(item);
      items.push(del);
    }
    const target = items[idx];
    if (!target) return false;
    target.scrollIntoView({ block: 'center' });
    target.click();
    return true;
  }, index).catch(() => false);
}

async function clickConfirmDialog(page) {
  // 删除确认弹窗（2026-12-16 实测）：「确定删除此评论？」+ 取消/确认。
  // 只点可见的 确认/确定 按钮；绝不点「删除」字样（会误匹配评论区
  // 自身的删除入口，弹窗未出现时就假报已确认）。
  for (let attempt = 0; attempt < 10; attempt++) {
    const clicked = await page.evaluate(() => {
      const btns = [...document.querySelectorAll('button')]
        .filter((el) => {
          const t = (el.textContent || '').trim();
          if (t !== '确认' && t !== '确定') return false;
          const r = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return r.width > 0 && r.height > 0
            && style.display !== 'none' && style.visibility !== 'hidden';
        });
      // 优先弹窗语境（含删除提示文案的祖先）内的按钮
      const inDialog = btns.find((btn) => {
        let node = btn;
        for (let depth = 0; depth < 6 && node.parentElement; depth++) {
          node = node.parentElement;
          if (/删除此评论|确定删除|确认删除/.test(node.innerText || '')) return true;
        }
        return false;
      });
      const target = inDialog || btns[0];
      if (!target) return null;
      target.click();
      return (target.textContent || '').trim();
    }).catch(() => null);
    if (clicked) return clicked;
    await sleep(500, 700);
  }
  return null;
}

async function openCommentDrawer(page) {
  await page.evaluate(async () => {
    const commentEl = document.querySelector('[class*="comment"]');
    if (commentEl) commentEl.scrollIntoView({ block: 'center' });
    else window.scrollTo(0, document.body.scrollHeight);
  }).catch(() => {});
  await sleep(1000, 1800);
  await dismissOverlays(page);
  if (await findCommentInput(page)) return true;
  for (const sel of COMMENT_OPEN_SELECTORS) {
    const btn = await page.$(sel).catch(() => null);
    if (btn && await btn.isVisible().catch(() => false)) {
      await btn.click().catch(() => {});
      await sleep(1500, 2500);
      if (await findCommentInput(page)) return true;
    }
  }
  return Boolean(await findCommentInput(page));
}

/**
 * 删除自己在作品前台页的一条一级评论。
 * --url 必填；--comment-id 与 --content 片段二选一；--dry-run 只定位不删。
 * 删除前核对作者为自己且唯一命中；删除后刷新复查标记消失才 deleted=true。
 */
export async function deleteComment(opts = {}) {
  const v = validateCommentDeleteOpts(opts);
  if (!v.ok) {
    const hints = {
      url_required: '--url 必填（作品前台 URL）',
      url_invalid: '--url 不是合法 URL',
      url_not_toutiao: '--url 必须是 toutiao.com 域名',
      comment_id_and_content_conflict: '--comment-id 与 --content 只能二选一',
      comment_id_or_content_required: '必须提供 --comment-id 或 --content 片段之一',
      unsupported_content_type: '暂不支持图文/微头条作品评论删除，仅支持视频作品',
    };
    throw new Error(`comment delete 参数不合法（${v.reason}）：${hints[v.reason] || ''}`);
  }
  const dryRun = Boolean(opts.dryRun);
  const meta = readAccountMeta(opts.account);

  const { context, page } = await launchBrowser(opts);
  try {
    await ensureLoggedIn(page);

    const deleteResponses = [];
    const postPathsSeen = [];
    const captureWindow = createCaptureWindow();
    page.on('response', async (response) => {
      try {
        if (!captureWindow.accepts()) return;
        const req = response.request();
        if (req.method() !== 'POST') return;
        let pathname = '';
        try { pathname = new URL(response.url()).pathname; } catch {}
        if (pathname && postPathsSeen.length < 20) {
          postPathsSeen.push(pathname);
        }
        if (!response.url().includes('comment')) return;
        const text = await response.text().catch(() => '');
        try { deleteResponses.push({ pathname, json: JSON.parse(text) }); } catch {}
      } catch {}
    });

    await page.goto(v.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitForStable(page);
    await sleep(1500, 2500);
    await dismissOverlays(page);

    const bodyText = await page.evaluate(() => document.body?.innerText || '').catch(() => '');
    if (detectRiskPrompt(bodyText)) {
      const shot = await screenshotForError(page, opts.account, 'delete-risk');
      throw new Error(`页面出现风控/验证提示，已停止${shot ? `，截图：${shot}` : ''}；请去掉 --headless 手动过验证后重试`);
    }
    if (detectLoginPrompt(bodyText)) {
      const shot = await screenshotForError(page, opts.account, 'delete-login');
      throw new Error(`前台页面未登录（www 域登录态可能已掉）${shot ? `，截图：${shot}` : ''}；请先 toutiao-ops auth check / auth login 后重试`);
    }

    await openCommentDrawer(page);
    await sleep(1000, 1800);

    const candidates = await extractDeleteCandidates(page);
    const match = matchDeleteCandidate(candidates, {
      commentId: v.commentId, content: v.content, selfName: meta.username,
    });
    if (!match.ok) {
      const shot = await screenshotForError(page, opts.account, 'delete-not-found');
      throw new Error(
        `未定位到可安全删除的目标评论（${match.reason}，候选 ${candidates.length} 条）`
        + `${shot ? `，截图：${shot}` : ''}；未删除任何评论`,
      );
    }
    const marker = v.content || match.candidate.text.slice(0, 30);
    const beforeShot = await screenshotForError(page, opts.account, 'delete-before');

    if (dryRun) {
      return buildCommentDeleteReceipt({
        articleId: v.articleId, url: v.url, type: v.type,
        commentId: v.commentId ?? match.candidate.id ?? null, content: v.content,
        deleted: false, dryRun: true, verificationReason: 'dry_run_not_deleted',
        extra: {
          candidate_author: match.candidate.author,
          candidate_text: match.candidate.text.slice(0, 200),
          candidates_seen: candidates.length,
          screenshot: beforeShot,
        },
      });
    }

    let confirmLabel = null;
    captureWindow.begin();
    try {
      const clicked = await clickDeleteAtIndex(page, match.index);
      if (!clicked) {
        throw new Error('目标评论的「删除」入口点击失败，未删除任何评论');
      }
      await sleep(1000, 1800);
      confirmLabel = await clickConfirmDialog(page);
      await sleep(2000, 3000);
    } finally {
      // 刷新复查前关闭窗口，刷新阶段 POST 不入 deleteResponses
      captureWindow.end();
    }

    // 核验：当前页标记消失 + 刷新后重新打开评论区仍消失
    const absentNow = await page.evaluate((m) => {
      const root = document.querySelector('.ttp-comment-wrapper') || document.body;
      return !(root?.innerText || '').includes(m);
    }, marker).catch(() => false);

    let absentAfterReload = false;
    if (absentNow) {
      await page.goto(v.url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await waitForStable(page);
      await sleep(1500, 2500);
      await dismissOverlays(page);
      await openCommentDrawer(page);
      await sleep(1000, 1800);
      absentAfterReload = await page.evaluate((m) => {
        const root = document.querySelector('.ttp-comment-wrapper') || document.body;
        return !(root?.innerText || '').includes(m);
      }, marker).catch(() => false);
    }
    const afterShot = await screenshotForError(page, opts.account, 'delete-after');
    const deleted = Boolean(absentNow && absentAfterReload);

    let apiResult = null;
    let apiPath = null;
    for (const { pathname, json } of deleteResponses) {
      const parsed = parseCommentPostResponse(json);
      if (parsed.ok || parsed.reason?.startsWith('api_error')) {
        apiResult = parsed;
        apiPath = pathname;
        break;
      }
    }

    return buildCommentDeleteReceipt({
      articleId: v.articleId, url: v.url, type: v.type,
      commentId: v.commentId ?? match.candidate.id ?? null, content: v.content,
      deleted, dryRun: false,
      verificationMethod: deleted ? 'dom_absent_after_reload' : 'none',
      verificationReason: deleted ? null : 'marker_still_present',
      extra: {
        candidate_author: match.candidate.author,
        candidate_text: match.candidate.text.slice(0, 200),
        confirm_label: confirmLabel,
        api_ok: apiResult ? apiResult.ok : null,
        api_path: apiPath,
        api_responses_seen: deleteResponses.length,
        api_response_fields: deleteResponses.map(({ json }) => Object.keys(json || {})),
        post_paths_seen: postPathsSeen,
        screenshot_before: beforeShot,
        screenshot_after: afterShot,
      },
    });
  } finally {
    await closeBrowser(context);
  }
}
