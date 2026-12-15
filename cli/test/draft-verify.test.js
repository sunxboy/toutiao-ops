/**
 * draft-verify.js 单元测试（无需浏览器：用假 page 回放草稿箱快照）。
 * 依据：2026-12-14 三条任务存草稿均 draft_id=null，需按标题+时长在草稿箱核对。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DRAFT_BOX_URL, parseDraftCount, parseDurationText, formatDuration,
  normalizeTitle, extractDraftId, matchDraftItem, verifyDraftInList,
} from '../src/draft-verify.js';

const TITLE = '[中文配音] AI时代的敏捷之心：大象生鱼片与XP';
const ITEMS = [
  { title: TITLE, duration: '19:03', hrefs: ['https://mp.toutiao.com/profile_v4/xigua/upload-video?pgc_id=7581234567890123456'], attrs: {} },
  { title: '[中文配音] 最重要的AI编程建议：用TDD管住智能体', duration: '14:16', hrefs: [], attrs: {} },
];

function fakePage(snapshots) {
  const calls = { goto: [], screenshot: [] };
  let i = 0;
  let url = 'https://mp.toutiao.com/profile_v4/manage/draft';
  return {
    calls,
    url: () => url,
    goto: async (u) => { calls.goto.push(u); url = u; },
    evaluate: async () => snapshots[Math.min(i++, snapshots.length - 1)],
    screenshot: async (o) => { calls.screenshot.push(o.path); },
  };
}

describe('纯函数', () => {
  it('草稿箱 URL / 条数 / 时长解析', () => {
    assert.equal(DRAFT_BOX_URL, 'https://mp.toutiao.com/profile_v4/manage/draft');
    assert.equal(parseDraftCount('体裁：全部\n共 7 条内容\n'), 7);
    assert.equal(parseDraftCount('共0条内容'), 0);
    assert.equal(parseDraftCount('加载中'), null);
    assert.equal(parseDurationText('19:03'), 1143);
    assert.equal(parseDurationText('▶ 1:02:03'), 3723);
    assert.equal(parseDurationText('刚刚'), null);
    assert.equal(formatDuration(1143.4), '19:03');
    assert.equal(normalizeTitle('  [中文配音]  标题 '), '[中文配音] 标题');
  });

  it('条目 ID：能取到就返回，取不到如实 null', () => {
    assert.equal(extractDraftId(ITEMS[0]), '7581234567890123456');
    assert.equal(extractDraftId({ hrefs: ['/profile_v4/graphic/publish?id=12'], attrs: { 'data-id': '7400000000000000001' } }), '7400000000000000001');
    assert.equal(extractDraftId(ITEMS[1]), null);
  });

  it('按标题+时长定位（时长容差 ±2s）', () => {
    const m = matchDraftItem(ITEMS, { title: TITLE, durationS: 1143.6 });
    assert.equal(m.title_match, true);
    assert.equal(m.duration_match, true);
    assert.equal(m.item.duration, '19:03');
    const wrong = matchDraftItem(ITEMS, { title: TITLE, durationS: 600 });
    assert.equal(wrong.duration_match, false);
    const none = matchDraftItem(ITEMS, { title: '不存在', durationS: 1143 });
    assert.equal(none.title_match, false);
    assert.equal(none.item, null);
  });
});

describe('verifyDraftInList', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tto-draft-'));
  const opts = { title: TITLE, durationS: 1143, screenshotDir: dir, timeoutMs: 10000, pollMs: 1, sleepFn: async () => {} };

  it('等过 0 条占位，列表稳定后定位并截图，draft_id 恒 null、条目 ID 在 draft_item_id', async () => {
    const empty = { text: '共 0 条内容', items: [] };
    const full = { text: '共 7 条内容', items: ITEMS };
    const page = fakePage([empty, empty, full, full]);
    const r = await verifyDraftInList(page, opts);
    assert.equal(r.draft_verified, true);
    assert.equal(r.draft_id, null);
    assert.equal(r.draft_item_id, '7581234567890123456');
    assert.equal(r.title_match, true);
    assert.equal(r.duration_match, true);
    assert.equal(r.list_count, 7);
    assert.ok(r.screenshot.startsWith(dir));
    assert.deepEqual(page.calls.screenshot, [r.screenshot]);
  });

  it('不在草稿箱页先跳转草稿箱', async () => {
    const page = fakePage([{ text: '共 2 条内容', items: ITEMS }]);
    await page.goto('https://mp.toutiao.com/profile_v4/xigua/upload-video');
    page.calls.goto.length = 0;
    await verifyDraftInList(page, opts);
    assert.deepEqual(page.calls.goto, [DRAFT_BOX_URL]);
  });

  it('时长不符 → draft_verified:false，取不到 ID 时 draft_id 为 null', async () => {
    const items = [{ ...ITEMS[0], duration: '09:59', hrefs: [] }];
    const page = fakePage([{ text: '共 1 条内容', items }]);
    const r = await verifyDraftInList(page, opts);
    assert.equal(r.draft_verified, false);
    assert.equal(r.duration_match, false);
    assert.equal(r.draft_id, null);
    assert.ok(r.screenshot);
  });

  it('列表始终 0 条占位 → 超时 draft_verified:false 且注明原因', async () => {
    const page = fakePage([{ text: '共 0 条内容', items: [] }]);
    const r = await verifyDraftInList(page, { ...opts, timeoutMs: 5, pollMs: 1 });
    assert.equal(r.draft_verified, false);
    assert.equal(r.reason, 'list_not_loaded');
    assert.equal(r.draft_id, null);
  });

  it('cleanup', () => rmSync(dir, { recursive: true, force: true }));
});
