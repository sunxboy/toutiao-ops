import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateCollectionName, findExactCollection, parseCollectionNames, validateCoverOption,
  parseVideoCollections, parseGraphicCollections,
} from '../src/collection-manage.js';

describe('validateCollectionName', () => {
  it('1-20 字合法，自动 trim', () => {
    assert.deepEqual(validateCollectionName(' 软件开发的未来 '), { ok: true, name: '软件开发的未来' });
    assert.equal(validateCollectionName('x'.repeat(20)).ok, true);
  });
  it('空/超长不合法', () => {
    assert.equal(validateCollectionName('  ').reason, 'empty');
    assert.equal(validateCollectionName('x'.repeat(21)).reason, 'too_long');
    assert.equal(validateCollectionName(null).reason, 'not_a_string');
  });
});

describe('findExactCollection', () => {
  it('精确匹配，不做包含匹配', () => {
    const list = [{ name: '软件开发的未来' }, { name: '软件开发' }];
    assert.equal(findExactCollection(list, '软件开发').name, '软件开发');
    assert.equal(findExactCollection(list, '软件'), null);
    assert.equal(findExactCollection(list, '不存在的合集'), null);
  });
  it('支持字符串列表与 trim', () => {
    assert.equal(findExactCollection(['合集A', '合集B'], ' 合集B '), '合集B');
    assert.equal(findExactCollection(null, '合集A'), null);
  });
});

describe('parseCollectionNames', () => {
  it('过滤 UI 文案/纯数字/超长行，去重', () => {
    const text = [
      '合集管理', '新建合集', '软件开发的未来', '3', '软件开发的未来',
      '这是一个超过二十个字的合集名称候选行应该被过滤掉啊', 'AI 编程实录', '编辑',
    ].join('\n');
    assert.deepEqual(parseCollectionNames(text), ['软件开发的未来', 'AI 编程实录']);
  });
  it('空文本返回空数组', () => {
    assert.deepEqual(parseCollectionNames(''), []);
  });
});

describe('validateCoverOption', () => {
  it('未提供封面合法，cover 为 null', () => {
    assert.deepEqual(validateCoverOption(undefined), { ok: true, cover: null });
    assert.deepEqual(validateCoverOption(''), { ok: true, cover: null });
    assert.deepEqual(validateCoverOption(null), { ok: true, cover: null });
  });
  it('存在的图片合法（扩展名大小写不敏感）', () => {
    const exists = (p) => p === '/tmp/cover.JPG';
    assert.deepEqual(validateCoverOption('/tmp/cover.JPG', exists), { ok: true, cover: '/tmp/cover.JPG' });
  });
  it('不存在/坏扩展名/非字符串不合法', () => {
    assert.equal(validateCoverOption('/tmp/nope.png', () => false).reason, 'not_found');
    assert.equal(validateCoverOption('/tmp/cover.gif', () => true).reason, 'bad_extension');
    assert.equal(validateCoverOption(42).reason, 'not_a_string');
  });
});

describe('parseVideoCollections（2026-12-13 实测结构）', () => {
  it('解析 GetAlbumInfoByMediaId Items，含 AlbumItemNum 实数', () => {
    const json = { status: 0, data: { Total: 1, Items: [{
      Title: '软件开发的未来：圆桌讨论', Id: '7718419831187309092',
      AlbumItemNum: 0, ArticleStatusInstance: { ItemStatusCode: 40 },
    }] } };
    assert.deepEqual(parseVideoCollections(json), [{
      name: '软件开发的未来：圆桌讨论', id: '7718419831187309092',
      kind: 'video', item_count: 0, status_code: 40,
    }]);
  });
  it('空/异常响应返回空数组', () => {
    assert.deepEqual(parseVideoCollections(null), []);
    assert.deepEqual(parseVideoCollections({ data: {} }), []);
  });
});

describe('parseGraphicCollections（2026-12-13 实测空列表）', () => {
  it('空列表与异常响应', () => {
    assert.deepEqual(parseGraphicCollections({ data: [], total_count: '0' }), []);
    assert.deepEqual(parseGraphicCollections(null), []);
  });
  it('防御式键名映射', () => {
    const out = parseGraphicCollections({ data: [{ title: '文章合集A', id: 123, sub_item_count: 3 }] });
    assert.deepEqual(out, [{ name: '文章合集A', id: '123', kind: 'graphic', item_count: 3, status_code: null }]);
  });
});
