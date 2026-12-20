import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  VIDEO_DECLARATIONS, DEFAULT_VIDEO_DECLARATIONS,
  resolveDeclarations, planDeclarationClicks, summarizeDeclarations,
  assertNoCollectionInPublishFlow,
} from '../src/declarations.js';

describe('resolveDeclarations (v0.3.11: 默认只勾 AI生成)', () => {
  it('未传/空字符串默认只勾 AI生成，绝不默认取自站外', () => {
    assert.deepEqual(DEFAULT_VIDEO_DECLARATIONS, ['AI生成']);
    assert.deepEqual(resolveDeclarations(undefined), ['AI生成']);
    assert.deepEqual(resolveDeclarations(null), ['AI生成']);
    assert.deepEqual(resolveDeclarations(''), ['AI生成']);
    assert.deepEqual(resolveDeclarations('  '), ['AI生成']);
    assert.ok(!resolveDeclarations(undefined).includes('取自站外'));
  });
  it('显式列表解析、去重、保序', () => {
    assert.deepEqual(resolveDeclarations('AI生成, AI生成'), ['AI生成']);
    assert.deepEqual(resolveDeclarations(['虚构演绎', 'AI生成']), ['虚构演绎', 'AI生成']);
  });
  it('非枚举声明报错', () => {
    assert.throws(() => resolveDeclarations('原创'), /作品声明不合法/);
    assert.throws(() => resolveDeclarations('AI生成,乱填'), /乱填/);
  });
  it('来源类声明互斥：AI生成与取自站外不可并存', () => {
    assert.throws(() => resolveDeclarations('AI生成,取自站外'), /互斥/);
    assert.throws(() => resolveDeclarations('取自站外,自行拍摄'), /互斥/);
    assert.throws(() => resolveDeclarations('引用站内,取自站外'), /互斥/);
  });
  it('枚举与平台一致', () => {
    assert.deepEqual(VIDEO_DECLARATIONS,
      ['取自站外', '引用站内', '自行拍摄', 'AI生成', '虚构演绎', '投资观点', '健康医疗']);
  });
});

describe('planDeclarationClicks (DOM 实勾状态驱动)', () => {
  it('平台预勾取自站外时取消它、勾上 AI生成', () => {
    const plan = planDeclarationClicks(
      { '取自站外': true, 'AI生成': false }, ['AI生成']);
    assert.deepEqual(plan.check, ['AI生成']);
    assert.deepEqual(plan.uncheck, ['取自站外']);
  });
  it('已勾 AI生成不重复点击（避免点掉）', () => {
    const plan = planDeclarationClicks({ 'AI生成': true }, ['AI生成']);
    assert.deepEqual(plan.check, []);
    assert.deepEqual(plan.uncheck, []);
  });
  it('未知状态（null）按未勾处理需点击核验', () => {
    const plan = planDeclarationClicks({}, ['AI生成']);
    assert.deepEqual(plan.check, ['AI生成']);
  });
});

describe('summarizeDeclarations (回执只认 DOM 核验)', () => {
  it('仅 AI生成实勾时 verified=true', () => {
    const s = summarizeDeclarations(['AI生成'], { 'AI生成': true, '取自站外': false });
    assert.deepEqual(s.declarations_requested, ['AI生成']);
    assert.deepEqual(s.declarations_applied, ['AI生成']);
    assert.equal(s.declarations_verified, true);
  });
  it('AI生成未实勾时 applied 为空、verified=false', () => {
    const s = summarizeDeclarations(['AI生成'], { 'AI生成': false });
    assert.deepEqual(s.declarations_applied, []);
    assert.equal(s.declarations_verified, false);
  });
  it('额外实勾取自站外时 verified=false 并列出 extra', () => {
    const s = summarizeDeclarations(['AI生成'],
      { 'AI生成': true, '取自站外': true });
    assert.equal(s.declarations_verified, false);
    assert.deepEqual(s.declarations_extra_checked, ['取自站外']);
  });
  it('读不到状态时不假报 verified', () => {
    const s = summarizeDeclarations(['AI生成'], null);
    assert.deepEqual(s.declarations_applied, []);
    assert.equal(s.declarations_verified, false);
  });
});

describe('assertNoCollectionInPublishFlow (去合集)', () => {
  it('--collection / --create-collection-if-missing 在发布流被拒', () => {
    assert.throws(() => assertNoCollectionInPublishFlow({ collection: '某合集' }), /合集/);
    assert.throws(
      () => assertNoCollectionInPublishFlow({ createCollectionIfMissing: true }), /合集/);
  });
  it('无合集参数放行', () => {
    assert.doesNotThrow(() => assertNoCollectionInPublishFlow({}));
    assert.doesNotThrow(() => assertNoCollectionInPublishFlow({ collection: null }));
  });
});
