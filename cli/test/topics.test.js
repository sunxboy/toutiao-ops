import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeTopic, parseTopics, collectTopics, topicCapFromText, topicRemainingFromText,
  TOPIC_INPUT_SELECTOR, summarizeTopicResults,
} from '../src/topics.js';

describe('normalizeTopic', () => {
  it('剥掉 # 与空白', () => {
    assert.deepEqual(normalizeTopic(' #AI编程 '), { ok: true, name: 'AI编程' });
  });
  it('拒绝空/含空白/含#/超长', () => {
    assert.equal(normalizeTopic('  ').reason, 'empty');
    assert.equal(normalizeTopic('AI 编程').reason, 'contains_whitespace');
    assert.equal(normalizeTopic('AI#编程').reason, 'contains_hash');
    assert.equal(normalizeTopic('x'.repeat(31)).reason, 'too_long');
  });
});

describe('parseTopics / collectTopics', () => {
  it('可重复 --topic 数组 + 逗号分隔混合，去重', () => {
    const { topics, rejected } = collectTopics({
      topic: ['AI编程', '软件工程,智能体'],
      topics: 'AI编程，需求管理、智能体',
    });
    assert.deepEqual(topics, ['AI编程', '软件工程', '智能体', '需求管理']);
    assert.deepEqual(rejected, []);
  });
  it('单字符串向后兼容', () => {
    assert.deepEqual(collectTopics({ topic: 'AI编程' }).topics, ['AI编程']);
    assert.deepEqual(collectTopics({}).topics, []);
  });
  it('不合法话题进 rejected，不进 topics', () => {
    const { topics, rejected } = parseTopics('AI 编程,软件工程');
    assert.deepEqual(topics, ['软件工程']);
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].reason, 'contains_whitespace');
  });
  it('大小写不敏感去重', () => {
    assert.deepEqual(parseTopics('AI,ai,Ai').topics, ['AI']);
  });
});

describe('topicCapFromText', () => {
  it('识别上限提示', () => {
    assert.equal(topicCapFromText('最多添加5个话题'), 5);
    assert.equal(topicCapFromText('话题 最多可选 10 个'), 10);
  });
  it('无提示返回 null，不臆测', () => {
    assert.equal(topicCapFromText('添加话题'), null);
    assert.equal(topicCapFromText(''), null);
  });
});

describe('summarizeTopicResults', () => {
  it('未 applied 的如实进 skipped 带原因', () => {
    const s = summarizeTopicResults(['A', 'B', 'C'], ['A'], { B: 'platform_cap_5' });
    assert.deepEqual(s.topics_requested, ['A', 'B', 'C']);
    assert.deepEqual(s.topics_applied, ['A']);
    assert.deepEqual(s.topics_skipped, [
      { topic: 'B', reason: 'platform_cap_5' },
      { topic: 'C', reason: 'not_confirmed_in_dom' },
    ]);
  });
});

describe('topicRemainingFromText / TOPIC_INPUT_SELECTOR（2026-12-13 实测回归）', () => {
  it('识别还可以添加N个话题', () => {
    assert.equal(topicRemainingFromText('#软件工程 还可以添加9个话题'), 9);
    assert.equal(topicRemainingFromText('还可以添加0个话题'), 0);
    assert.equal(topicRemainingFromText('请输入'), null);
  });
  it('选择器同时匹配填入前后的 placeholder', () => {
    assert.ok(TOPIC_INPUT_SELECTOR.includes('placeholder="请输入"'));
    assert.ok(TOPIC_INPUT_SELECTOR.includes('arco-input-tag-input'));
  });
});
