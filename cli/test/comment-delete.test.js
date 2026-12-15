/**
 * comment delete（一级自评删除）纯函数契约测试（CLI v0.3.7）。
 * 依据：2026-12-15/16 真发测试评论闭环——comment post 真实提交成功
 * （前台截图可见），但回执核验误报 no_api_or_dom_evidence：API 拦截
 * 未捕获、DOM 回退只看「首条」选择器命中了非评论元素。修复：DOM
 * 核验扫描评论区全部条目文本。删除为 post 的对称清理能力：只删
 * 作者为自己且文本含指定片段（或 commentId 一致）的那一条。
 * 契约：
 *   1. --url 必填且须 toutiao.com；--comment-id 与 --content 二选一互斥。
 *   2. 候选匹配：片段命中 + 作者一致才可删；多条命中拒绝（防误删）。
 *   3. 回执 deleted 只在删除后标记消失核验通过时 true；dry-run 不删。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateCommentDeleteOpts,
  matchDeleteCandidate,
  buildCommentDeleteReceipt,
  evaluateDomVerification,
} from '../src/comment-manage.js';

describe('validateCommentDeleteOpts 参数校验', () => {
  it('--url 缺失 → 报错', () => {
    assert.equal(validateCommentDeleteOpts({ content: '标记' }).reason, 'url_required');
  });
  it('--url 非 toutiao.com → 报错', () => {
    const r = validateCommentDeleteOpts({ url: 'https://example.com/video/1/', content: '标记' });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'url_not_toutiao');
  });
  it('--comment-id 与 --content 同时给 → 互斥报错', () => {
    const r = validateCommentDeleteOpts({
      url: 'https://www.toutiao.com/video/7719421508191388189/',
      commentId: '123', content: '标记',
    });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'comment_id_and_content_conflict');
  });
  it('两者都不给 → 报错', () => {
    const r = validateCommentDeleteOpts({ url: 'https://www.toutiao.com/video/1/' });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'comment_id_or_content_required');
  });
  it('合法 --url + --content 片段：解析 articleId/type', () => {
    const r = validateCommentDeleteOpts({
      url: 'https://www.toutiao.com/video/7719421508191388189/', content: 'NF9NCBRI',
    });
    assert.equal(r.ok, true);
    assert.equal(r.articleId, '7719421508191388189');
    assert.equal(r.type, 'video');
    assert.equal(r.content, 'NF9NCBRI');
    assert.equal(r.commentId, null);
  });
  it('合法 --url + --comment-id', () => {
    const r = validateCommentDeleteOpts({
      url: 'https://www.toutiao.com/article/111/', commentId: '999',
    });
    assert.equal(r.ok, true);
    assert.equal(r.commentId, '999');
    assert.equal(r.content, null);
  });
});

describe('matchDeleteCandidate 候选匹配（防误删）', () => {
  const candidates = [
    { text: '开发老兵 先让代码可读（测试评论 NF9NCBRI，稍后删除） 回复 刚刚 删除', author: '开发老兵', id: null },
    { text: '别人 写的评论 回复', author: '别人', id: '555' },
  ];
  it('片段命中且作者一致 → 唯一候选', () => {
    const r = matchDeleteCandidate(candidates, { content: 'NF9NCBRI', selfName: '开发老兵' });
    assert.equal(r.ok, true);
    assert.equal(r.index, 0);
  });
  it('片段命中但作者不一致 → 拒绝', () => {
    const r = matchDeleteCandidate(candidates, { content: '写的评论', selfName: '开发老兵' });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'author_mismatch');
  });
  it('多条命中 → 拒绝（不确定删哪条）', () => {
    const dup = [candidates[0], { ...candidates[0] }];
    const r = matchDeleteCandidate(dup, { content: 'NF9NCBRI', selfName: '开发老兵' });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'multiple_matches');
  });
  it('无命中 → not_found', () => {
    const r = matchDeleteCandidate(candidates, { content: '不存在的标记', selfName: '开发老兵' });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'not_found');
  });
  it('commentId 命中（候选带 id 时）', () => {
    const r = matchDeleteCandidate(
      [{ text: '开发老兵 某评论 删除', author: '开发老兵', id: '999' }],
      { commentId: '999', selfName: '开发老兵' },
    );
    assert.equal(r.ok, true);
    assert.equal(r.index, 0);
  });
});

describe('buildCommentDeleteReceipt 回执契约', () => {
  it('删除核验通过：deleted=true、success=true', () => {
    const r = buildCommentDeleteReceipt({
      articleId: '7719421508191388189',
      url: 'https://www.toutiao.com/video/7719421508191388189/',
      commentId: null, content: 'NF9NCBRI', deleted: true, dryRun: false,
      verificationMethod: 'dom_absent',
    });
    assert.equal(r.success, true);
    assert.equal(r.action, 'comment_delete');
    assert.equal(r.deleted, true);
    assert.ok('commentId' in r);
    assert.equal(r.commentId, null);
  });
  it('未删掉：deleted=false、success=false，不假报', () => {
    const r = buildCommentDeleteReceipt({
      url: 'https://www.toutiao.com/video/1/', content: '标记',
      deleted: false, dryRun: false, verificationReason: 'marker_still_present',
    });
    assert.equal(r.success, false);
    assert.equal(r.deleted, false);
  });
  it('dry-run：标注未删除，success=true 但 deleted=false', () => {
    const r = buildCommentDeleteReceipt({
      url: 'https://www.toutiao.com/video/1/', content: '标记',
      deleted: false, dryRun: true,
    });
    assert.equal(r.success, true);
    assert.equal(r.dry_run, true);
    assert.equal(r.deleted, false);
    assert.ok(r.message.includes('dry-run'));
  });
});

describe('evaluateDomVerification 修复：扫描评论区全部条目', () => {
  it('刚发文本不在首条但在列表全文中 → 通过（2026-12-16 真发误报回归）', () => {
    assert.equal(evaluateDomVerification({
      inputValue: '',
      firstCommentText: '评论 1 说点什么吧',
      commentListText: '评论 1 开发老兵 先让代码可读，再谈优雅，顺序别反。（测试评\n论 NF9NCBRI，稍后删除） 回复 刚刚 删除',
      content: '先让代码可读，再谈优雅，顺序别反。（测试评论 NF9NCBRI，稍后删除）',
    }), true);
  });
  it('列表全文无刚发文本 → 不通过', () => {
    assert.equal(evaluateDomVerification({
      inputValue: '', firstCommentText: '', commentListText: '暂无评论', content: '沙发',
    }), false);
  });
});
