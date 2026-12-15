/**
 * comment post（一级自评/抢沙发）纯函数契约测试（CLI v0.3.6）。
 * 依据：2026-12-15 Gemini 分享建议（share.gemini.google/OYhiVX2lH4KE），
 * 经仓库实况核对：comment 命令组此前只有 list/reply/like，reply 依赖
 * 先选中已有评论，无法在自己作品下发一级评论。
 * 契约：
 *   1. --article-id 与 --url 二选一必填、互斥；--content 必填非空、
 *      保守上限 500 字（仓库/平台无确据，未经真实登录态联调验证）。
 *   2. 三种类型前台 URL 构造：article=/article/、video=/video/、
 *      weitoutiao=/w/；作品列表条目归一化 itemId/groupId/title/type/
 *      status/url，旧字段保留（增量添加）。
 *   3. 发评接口响应解析：业务成功才 ok；commentId 拿不到显式 null，
 *      永不编造；comment_verified 只在 API/DOM 核验通过时为 true。
 *   4. 审核中/草稿/未通过/仅我可见状态拦截，不得对未公开作品发评。
 *   5. dry-run 回执明确标注未提交（submitted=false）。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_COMMENT_LENGTH,
  COMMENT_INPUT_SELECTORS,
  validateCommentPostOpts,
  parseCommentPostResponse,
  buildCommentPostReceipt,
  detectLoginPrompt,
  detectRiskPrompt,
  compareOwnership,
  evaluateDomVerification,
} from '../src/comment-manage.js';
import {
  buildContentUrl,
  normalizeContentItem,
  extractContentItems,
  findOwnContent,
  commentBlockReason,
} from '../src/content-manage.js';

describe('validateCommentPostOpts 参数校验', () => {
  it('--article-id 与 --url 同时给 → 互斥报错', () => {
    const r = validateCommentPostOpts({
      articleId: '123', url: 'https://www.toutiao.com/article/123/', content: '好',
    });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'article_id_and_url_conflict');
  });

  it('两者都不给 → 必填报错', () => {
    const r = validateCommentPostOpts({ content: '好' });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'article_id_or_url_required');
  });

  it('--content 缺失/空白 → 报错', () => {
    assert.equal(validateCommentPostOpts({ articleId: '1' }).reason, 'content_required');
    assert.equal(validateCommentPostOpts({ articleId: '1', content: '   ' }).reason, 'content_required');
  });

  it(`--content 超过保守上限 ${500} 字 → 报错；恰好上限通过`, () => {
    assert.equal(MAX_COMMENT_LENGTH, 500);
    const over = validateCommentPostOpts({ articleId: '1', content: '字'.repeat(501) });
    assert.equal(over.ok, false);
    assert.equal(over.reason, 'content_too_long');
    assert.equal(validateCommentPostOpts({ articleId: '1', content: '字'.repeat(500) }).ok, true);
  });

  it('--url 非 toutiao.com 域名 → 报错', () => {
    const r = validateCommentPostOpts({ url: 'https://example.com/article/1/', content: '好' });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'url_not_toutiao');
  });

  it('--url 合法时解析出 articleId 与 type', () => {
    const r = validateCommentPostOpts({ url: 'https://www.toutiao.com/video/7718406538502750761/', content: '沙发' });
    assert.equal(r.ok, true);
    assert.equal(r.articleId, '7718406538502750761');
    assert.equal(r.type, 'video');
    assert.equal(r.url, 'https://www.toutiao.com/video/7718406538502750761/');
  });

  it('--type 非法值 → 报错；合法值透传（仅 article-id 兜底拼 URL 用）', () => {
    assert.equal(validateCommentPostOpts({ articleId: '1', content: '好', type: 'photo' }).reason, 'bad_type');
    // 2026-12-16 范围：仅视频作品，图文/微头条 --type 入口拒绝
    assert.equal(validateCommentPostOpts({ articleId: '1', content: '好', type: 'weitoutiao' }).reason, 'unsupported_content_type');
    const r = validateCommentPostOpts({ articleId: '1', content: '好', type: 'video' });
    assert.equal(r.ok, true);
    assert.equal(r.type, 'video');
  });
});

describe('buildContentUrl 三种类型 URL 构造', () => {
  it('article / video / weitoutiao', () => {
    assert.equal(buildContentUrl('article', '111'), 'https://www.toutiao.com/article/111/');
    assert.equal(buildContentUrl('video', '222'), 'https://www.toutiao.com/video/222/');
    assert.equal(buildContentUrl('weitoutiao', '333'), 'https://www.toutiao.com/w/333/');
  });
  it('未知类型或空 ID 返回 null，不编造 URL', () => {
    assert.equal(buildContentUrl('photo', '111'), null);
    assert.equal(buildContentUrl('article', ''), null);
    assert.equal(buildContentUrl('article', null), null);
  });
});

describe('normalizeContentItem 作品条目归一化（增量，保留原字段）', () => {
  it('item_id/group_id/title/article_type/status/url 归一化', () => {
    const raw = {
      item_id: '7718406538502750761', group_id: '7718406538502750760',
      title: '标题', article_type: '视频', status: '已发布',
      url: 'https://www.toutiao.com/video/7718406538502750761/', reads: 42,
    };
    const n = normalizeContentItem(raw);
    assert.equal(n.itemId, '7718406538502750761');
    assert.equal(n.groupId, '7718406538502750760');
    assert.equal(n.title, '标题');
    assert.equal(n.type, 'video');
    assert.equal(n.status, 'published');
    assert.equal(n.url, 'https://www.toutiao.com/video/7718406538502750761/');
    assert.equal(n.reads, 42); // 原字段兼容保留
    assert.equal(n.item_id, '7718406538502750761');
  });

  it('无 url 时按类型+ID 构造；微头条识别', () => {
    const n = normalizeContentItem({ item_id_str: '999', title: '微', article_type: '微头条', status_text: '审核中' });
    assert.equal(n.itemId, '999');
    assert.equal(n.type, 'weitoutiao');
    assert.equal(n.status, 'reviewing');
    assert.equal(n.url, 'https://www.toutiao.com/w/999/');
  });

  it('状态文本映射：草稿/未通过/仅我可见/未知', () => {
    assert.equal(normalizeContentItem({ item_id: '1', status: '草稿' }).status, 'draft');
    assert.equal(normalizeContentItem({ item_id: '1', status: '审核未通过' }).status, 'rejected');
    assert.equal(normalizeContentItem({ item_id: '1', status: '仅我可见' }).status, 'private');
    assert.equal(normalizeContentItem({ item_id: '1' }).status, 'unknown');
  });

  it('extractContentItems 从拦截响应里摊平条目并归一化', () => {
    const items = extractContentItems([
      { data: { data: [{ item_id: '1', title: 'a' }, { item_id: '2', title: 'b' }] } },
      { data: [{ item_id: '3', title: 'c' }] },
      { unrelated: true },
    ]);
    assert.deepEqual(items.map((i) => i.itemId), ['1', '2', '3']);
  });

  it('findOwnContent 按 itemId 或 groupId 匹配', () => {
    const items = extractContentItems([{ data: [{ item_id: '1', group_id: '9', title: 'a' }] }]);
    assert.equal(findOwnContent(items, '1').title, 'a');
    assert.equal(findOwnContent(items, '9').title, 'a');
    assert.equal(findOwnContent(items, '404'), null);
  });
});

describe('mp_provider 真实形状归一化（2026-12-15 登录态实测）', () => {
  it('assembleCell.itemCell.articleBase + reviewInfo.status=3 → private（仅我可见）', () => {
    const items = extractContentItems([{
      errno: 0, total_number: 72,
      data: {
        0: { assembleCell: { itemCell: {
          articleBase: { gidStr: '7719421508191388189', groupID: '7719421508191388189',
            title: '[中文配音] Fowler谈重构的6种工作流', itemStatus: 20, visibilityLevel: 0,
            articleURL: 'https://m.toutiaoimg.com/i7719421508191388189/' },
          videoInfo: { duration: 1624 },
          reviewInfo: { status: 3 },
        } } },
        1: { assembleCell: { itemCell: {
          articleBase: { gidStr: '111', title: '公开视频', itemStatus: 20, visibilityLevel: 0 },
          videoInfo: {}, reviewInfo: { status: 1 },
        } } },
      },
    }]);
    assert.equal(items.length, 2);
    assert.equal(items[0].itemId, '7719421508191388189');
    assert.equal(items[0].type, 'video');
    assert.equal(items[0].status, 'private');
    assert.equal(items[0].url, 'https://www.toutiao.com/video/7719421508191388189/');
    assert.ok(commentBlockReason(items[0]).includes('private'));
    assert.equal(items[1].status, 'published');
    assert.equal(commentBlockReason(items[1]), null);
  });
});

describe('commentBlockReason 状态拦截', () => {
  it('审核中/草稿/未通过/仅我可见拦截并给出原因', () => {
    for (const status of ['reviewing', 'draft', 'rejected', 'private']) {
      const reason = commentBlockReason({ status, title: 't' });
      assert.ok(reason && reason.includes(status), `${status} 应被拦截`);
    }
  });
  it('已发布与未知状态不拦截（未知如实记录、不假装已核验）', () => {
    assert.equal(commentBlockReason({ status: 'published' }), null);
    assert.equal(commentBlockReason({ status: 'unknown' }), null);
  });
});

describe('parseCommentPostResponse 发评接口响应解析', () => {
  it('err_no=0 且带 comment_id → ok + commentId', () => {
    const r = parseCommentPostResponse({ err_no: 0, message: 'success', data: { comment_id: '7616903856538436387' } });
    assert.equal(r.ok, true);
    assert.equal(r.commentId, '7616903856538436387');
  });
  it('message=success 且 data.id_str → ok + commentId', () => {
    const r = parseCommentPostResponse({ message: 'success', data: { id_str: '12345' } });
    assert.equal(r.ok, true);
    assert.equal(r.commentId, '12345');
  });
  it('业务成功但无 id → ok 且 commentId 显式 null（不编造）', () => {
    const r = parseCommentPostResponse({ err_no: 0, message: 'success', data: {} });
    assert.equal(r.ok, true);
    assert.equal(r.commentId, null);
  });
  it('err_no 非 0 → 失败带原因', () => {
    const r = parseCommentPostResponse({ err_no: 1001, message: '操作频繁' });
    assert.equal(r.ok, false);
    assert.ok(r.reason.includes('1001'));
  });
  it('空/无关响应 → 不 ok', () => {
    assert.equal(parseCommentPostResponse(null).ok, false);
    assert.equal(parseCommentPostResponse({ data: { comments: [] } }).ok, false);
  });
});

describe('buildCommentPostReceipt 回执契约', () => {
  it('成功核验：字段齐全，commentId 显式存在', () => {
    const r = buildCommentPostReceipt({
      articleId: '111', url: 'https://www.toutiao.com/article/111/', type: 'article',
      commentId: '999', commentVerified: true, verificationMethod: 'api',
      ownershipVerified: true, dryRun: false, submitted: true,
    });
    assert.equal(r.success, true);
    assert.equal(r.action, 'comment_post');
    assert.equal(r.commentId, '999');
    assert.equal(r.comment_verified, true);
    assert.equal(r.ownership_verified, true);
    assert.equal(r.dry_run, false);
    assert.equal(r.submitted, true);
  });

  it('未核验：commentId 显式 null、comment_verified=false、success=false', () => {
    const r = buildCommentPostReceipt({
      articleId: '111', url: 'https://www.toutiao.com/article/111/', type: 'article',
      commentId: null, commentVerified: false, verificationMethod: 'none',
      verificationReason: 'no_api_or_dom_evidence',
      ownershipVerified: false, dryRun: false, submitted: true,
    });
    assert.equal(r.success, false);
    assert.ok('commentId' in r);
    assert.equal(r.commentId, null);
    assert.equal(r.comment_verified, false);
    assert.equal(r.ownership_verified, false);
  });

  it('dry-run：标注未提交，success=true 但 submitted=false、未核验', () => {
    const r = buildCommentPostReceipt({
      articleId: '111', url: 'https://www.toutiao.com/article/111/', type: 'article',
      commentId: null, commentVerified: false, verificationMethod: 'none',
      ownershipVerified: true, dryRun: true, submitted: false,
    });
    assert.equal(r.success, true);
    assert.equal(r.dry_run, true);
    assert.equal(r.submitted, false);
    assert.equal(r.comment_verified, false);
    assert.ok(r.message.includes('dry-run'));
  });
});

describe('登录/风控提示与归属/DOM 核验纯逻辑', () => {
  it('detectLoginPrompt 识别未登录提示', () => {
    assert.equal(detectLoginPrompt('登录后评论'), true);
    assert.equal(detectLoginPrompt('请先登录再发表评论'), true);
    assert.equal(detectLoginPrompt('写下你的评论'), false);
  });
  it('detectRiskPrompt 识别滑块/验证码/频繁', () => {
    assert.equal(detectRiskPrompt('请完成滑块验证'), true);
    assert.equal(detectRiskPrompt('操作频繁，请稍后再试'), true);
    assert.equal(detectRiskPrompt('评论成功'), false);
  });
  it('compareOwnership：一致核验通过、不一致拒绝、缺失如实未核验', () => {
    assert.deepEqual(compareOwnership('123', '123'), { verified: true, mismatch: false });
    assert.deepEqual(compareOwnership('123', '456'), { verified: false, mismatch: true });
    assert.deepEqual(compareOwnership('', '456'), { verified: false, mismatch: false });
    assert.deepEqual(compareOwnership('123', ''), { verified: false, mismatch: false });
  });
  it('evaluateDomVerification：输入框清空且首条含刚发文本才通过', () => {
    assert.equal(evaluateDomVerification({ inputValue: '', firstCommentText: '沙发 刚刚', content: '沙发' }), true);
    assert.equal(evaluateDomVerification({ inputValue: '沙发', firstCommentText: '沙发', content: '沙发' }), false);
    assert.equal(evaluateDomVerification({ inputValue: '', firstCommentText: '别人的评论', content: '沙发' }), false);
  });
  it('评论输入框选择器为按优先级排序的配置数组（覆盖图文/微头条/视频）', () => {
    assert.ok(Array.isArray(COMMENT_INPUT_SELECTORS));
    assert.ok(COMMENT_INPUT_SELECTORS.length >= 3);
    assert.ok(COMMENT_INPUT_SELECTORS.some((s) => s.includes('textarea')));
    assert.ok(COMMENT_INPUT_SELECTORS.some((s) => s.includes('contenteditable')));
  });
});
