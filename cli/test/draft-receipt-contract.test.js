/**
 * draft-id-not-returned 契约测试（CLI v0.3.5，用户 2026-12-15 批准晋升）。
 * 依据：同签名 5 条任务复现——平台存草稿不返回 draft_id，
 * 下游 publish_result 只能记 null 并靠草稿箱截图+标题/时长核验。
 * 契约：
 *   1. draft_id 恒为 null（显式字段，永不编造、永不拿条目 ID 冒充）；
 *      列表里取到的条目 ID 改名 draft_item_id 作为核验证据。
 *   2. draft_verification 证据字段规范化：所有分支（匹配/不匹配/
 *      列表未加载/核验异常）字段齐全，缺失如实 null/false。
 *   3. 回执字段完整性：draft_id/draft_item_id/draft_verified/
 *      draft_screenshot/draft_box_url/draft_verification 恒存在；
 *      非草稿路径 draft_verified=null（不适用），草稿路径恒 boolean。
 *   4. 向后兼容：旧字段名全部保留，只新增 draft_item_id。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DRAFT_BOX_URL, normalizeDraftVerification, buildDraftReceipt, verifyDraftInList,
} from '../src/draft-verify.js';

const EVIDENCE_KEYS = [
  'draft_verified', 'draft_id', 'draft_item_id', 'screenshot', 'title_match',
  'duration_match', 'expected_duration', 'matched', 'same_title_count',
  'list_count', 'reason',
];
const RECEIPT_KEYS = [
  'draft_id', 'draft_item_id', 'draft_verified',
  'draft_screenshot', 'draft_box_url', 'draft_verification',
];

describe('draft_id 恒 null 契约', () => {
  it('核验对象里即使带入条目 ID，draft_id 也恒 null，ID 进 draft_item_id', () => {
    const v = normalizeDraftVerification({
      draft_verified: true, draft_id: '7581234567890123456', screenshot: '/tmp/x.png',
      title_match: true, duration_match: true, reason: 'matched',
    });
    assert.equal(v.draft_id, null);
    assert.equal(v.draft_item_id, '7581234567890123456');
  });

  it('空/异常输入也产出字段齐全的证据对象', () => {
    for (const input of [undefined, null, {}, { draft_verified: false, reason: 'verify_error: boom' }]) {
      const v = normalizeDraftVerification(input);
      assert.deepEqual(Object.keys(v).sort(), [...EVIDENCE_KEYS].sort());
      assert.equal(v.draft_id, null);
      assert.equal(v.draft_item_id, null);
      assert.equal(typeof v.draft_verified, 'boolean');
    }
    assert.equal(normalizeDraftVerification({ reason: 'verify_error: boom' }).reason, 'verify_error: boom');
  });

  it('verifyDraftInList 匹配时 draft_id 恒 null、条目 ID 在 draft_item_id', async () => {
    const items = [{
      title: 'T', duration: '19:03',
      hrefs: ['https://mp.toutiao.com/profile_v4/xigua/upload-video?pgc_id=7581234567890123456'],
      attrs: {},
    }];
    const page = {
      url: () => DRAFT_BOX_URL,
      goto: async () => {},
      evaluate: async () => ({ text: '共 1 条内容', items }),
      screenshot: async () => {},
    };
    const r = await verifyDraftInList(page, {
      title: 'T', durationS: 1143, timeoutMs: 10000, pollMs: 1, sleepFn: async () => {},
    });
    assert.equal(r.draft_verified, true);
    assert.equal(r.draft_id, null);
    assert.equal(r.draft_item_id, '7581234567890123456');
    assert.deepEqual(Object.keys(r).sort(), [...EVIDENCE_KEYS].sort());
  });

  it('verifyDraftInList 列表未加载分支字段同样齐全', async () => {
    const page = {
      url: () => DRAFT_BOX_URL,
      goto: async () => {},
      evaluate: async () => ({ text: '共 0 条内容', items: [] }),
      screenshot: async () => {},
    };
    const r = await verifyDraftInList(page, {
      title: 'T', durationS: 1143, timeoutMs: 5, pollMs: 1, sleepFn: async () => {},
    });
    assert.equal(r.draft_verified, false);
    assert.equal(r.reason, 'list_not_loaded');
    assert.deepEqual(Object.keys(r).sort(), [...EVIDENCE_KEYS].sort());
  });
});

describe('回执字段完整性（publish_result 可原样抄录）', () => {
  it('草稿路径：字段恒存在，draft_verified 为 boolean', () => {
    const receipt = buildDraftReceipt({ draft_verified: true, draft_id: '7581', screenshot: '/tmp/x.png', reason: 'matched' });
    assert.deepEqual(Object.keys(receipt).sort(), [...RECEIPT_KEYS].sort());
    assert.equal(receipt.draft_id, null);
    assert.equal(receipt.draft_item_id, '7581');
    assert.equal(receipt.draft_verified, true);
    assert.equal(receipt.draft_screenshot, '/tmp/x.png');
    assert.equal(receipt.draft_box_url, DRAFT_BOX_URL);
    assert.equal(receipt.draft_verification.draft_id, null);
  });

  it('核验失败/异常：draft_verified=false，不得冒充已核验', () => {
    const receipt = buildDraftReceipt({ draft_verified: false, reason: 'verify_error: boom' });
    assert.equal(receipt.draft_verified, false);
    assert.equal(receipt.draft_id, null);
    assert.equal(receipt.draft_screenshot, null);
    assert.equal(receipt.draft_verification.reason, 'verify_error: boom');
  });

  it('非草稿路径（null）：字段仍齐全，draft_verified=null 表示不适用', () => {
    const receipt = buildDraftReceipt(null);
    assert.deepEqual(Object.keys(receipt).sort(), [...RECEIPT_KEYS].sort());
    assert.equal(receipt.draft_id, null);
    assert.equal(receipt.draft_item_id, null);
    assert.equal(receipt.draft_verified, null);
    assert.equal(receipt.draft_screenshot, null);
    assert.equal(receipt.draft_verification, null);
  });
});
