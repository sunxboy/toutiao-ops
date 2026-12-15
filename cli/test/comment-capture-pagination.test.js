import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCaptureWindow, validateCommentPostOpts } from '../src/comment-manage.js';
import { normalizeMaxPages, searchOwnContentPages } from '../src/content-manage.js';

// ── Gemini 2026-12-16 复查第 1 点：监听窗口收紧 ──────────────────
// 提交/删除点击前的页面加载 POST 不得混入响应判断；delete 刷新复查
// 阶段的 POST 同样不得入 deleteResponses。

test('capture window: 窗口外（加载阶段）POST 不捕获，窗口内捕获', () => {
  const w = createCaptureWindow();
  assert.equal(w.accepts(), false);
  w.begin();
  assert.equal(w.accepts(), true);
  w.end();
  assert.equal(w.accepts(), false);
});

test('capture window: end 后可再次 begin（delete 刷新前关闭语义）', () => {
  const w = createCaptureWindow();
  w.begin(); w.end();
  assert.equal(w.accepts(), false);
  w.begin();
  assert.equal(w.accepts(), true);
});

// ── Gemini 第 3 点：老作品翻页查找 ────────────────────────────────

const item = (id) => ({ itemId: String(id), groupId: null, title: `t${id}` });

test('searchOwnContentPages: 第二页命中即停，不再翻第三页', async () => {
  const pages = [[item(1), item(2)], [item(3), item(4)], [item(5)]];
  let calls = 0;
  const r = await searchOwnContentPages(async (i) => { calls++; return pages[i] || []; }, '4', { maxPages: 5 });
  assert.equal(r.item.itemId, '4');
  assert.equal(r.pagesSearched, 2);
  assert.equal(calls, 2);
});

test('searchOwnContentPages: 翻完未找到返回 null 并报告页数', async () => {
  const pages = [[item(1)], [item(2)], []];
  const r = await searchOwnContentPages(async (i) => pages[i] || [], '99', { maxPages: 5 });
  assert.equal(r.item, null);
  assert.equal(r.pagesSearched, 3);
  assert.equal(r.stopReason, 'empty_page');
});

test('searchOwnContentPages: 重复页（下一页按钮失效）终止', async () => {
  const page = [item(1), item(2)];
  let calls = 0;
  const r = await searchOwnContentPages(async () => { calls++; return page; }, '99', { maxPages: 10 });
  assert.equal(r.item, null);
  assert.equal(r.stopReason, 'duplicate_page');
  assert.equal(calls, 2);
});

test('searchOwnContentPages: maxPages 上限生效', async () => {
  let calls = 0;
  const r = await searchOwnContentPages(async (i) => { calls++; return [item(i + 1)]; }, '99', { maxPages: 3 });
  assert.equal(r.item, null);
  assert.equal(r.pagesSearched, 3);
  assert.equal(r.stopReason, 'max_pages');
  assert.equal(calls, 3);
});

test('searchOwnContentPages: groupId 亦可命中', async () => {
  const r = await searchOwnContentPages(
    async () => [{ itemId: '1', groupId: '777' }], '777', { maxPages: 2 });
  assert.equal(r.item.groupId, '777');
});

test('normalizeMaxPages: 默认 5，钳制 1..20，非法回默认', () => {
  assert.equal(normalizeMaxPages(undefined), 5);
  assert.equal(normalizeMaxPages('3'), 3);
  assert.equal(normalizeMaxPages(0), 1);
  assert.equal(normalizeMaxPages(999), 20);
  assert.equal(normalizeMaxPages('abc'), 5);
});

test('validateCommentPostOpts: --max-pages 透传并归一化', () => {
  const v = validateCommentPostOpts({ articleId: '123', content: 'hi', maxPages: '8' });
  assert.equal(v.ok, true);
  assert.equal(v.maxPages, 8);
  const d = validateCommentPostOpts({ articleId: '123', content: 'hi' });
  assert.equal(d.maxPages, 5);
});

// ── 用户 2026-12-16 范围：仅视频作品、纯文字评论 ──────────────────
import { validateCommentDeleteOpts, unsupportedCommentTypeReason } from '../src/comment-manage.js';

test('comment post: 图文/微头条 URL 拒绝，视频 URL 放行', () => {
  assert.equal(validateCommentPostOpts({ url: 'https://www.toutiao.com/article/123/', content: 'hi' }).ok, false);
  assert.equal(validateCommentPostOpts({ url: 'https://www.toutiao.com/w/123/', content: 'hi' }).ok, false);
  assert.equal(validateCommentPostOpts({ url: 'https://www.toutiao.com/video/123/', content: 'hi' }).ok, true);
});

test('comment post: --type 图文/微头条拒绝，video 放行', () => {
  assert.equal(validateCommentPostOpts({ articleId: '1', content: 'hi', type: 'article' }).ok, false);
  assert.equal(validateCommentPostOpts({ articleId: '1', content: 'hi', type: 'weitoutiao' }).ok, false);
  assert.equal(validateCommentPostOpts({ articleId: '1', content: 'hi', type: 'video' }).ok, true);
});

test('comment delete: 图文/微头条 URL 拒绝，视频 URL 放行', () => {
  assert.equal(validateCommentDeleteOpts({ url: 'https://www.toutiao.com/article/123/', content: 'x' }).ok, false);
  assert.equal(validateCommentDeleteOpts({ url: 'https://www.toutiao.com/w/123/', content: 'x' }).ok, false);
  assert.equal(validateCommentDeleteOpts({ url: 'https://www.toutiao.com/video/123/', content: 'x' }).ok, true);
});

test('unsupportedCommentTypeReason: 解析出非视频类型拒绝', () => {
  assert.match(unsupportedCommentTypeReason({ type: 'article', url: 'https://www.toutiao.com/article/1/' }), /仅支持视频/);
  assert.match(unsupportedCommentTypeReason({ type: 'weitoutiao', url: 'https://www.toutiao.com/w/1/' }), /仅支持视频/);
  assert.equal(unsupportedCommentTypeReason({ type: 'video', url: 'https://www.toutiao.com/video/1/' }), null);
  assert.equal(unsupportedCommentTypeReason({ type: 'unknown', url: 'https://www.toutiao.com/video/1/' }), null);
  assert.match(unsupportedCommentTypeReason({ type: 'unknown', url: null }), /仅支持视频/);
});
