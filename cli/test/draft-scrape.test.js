/**
 * scrapeDraftList 在真实 Chromium 中跑合成草稿箱 DOM（结构仿 2026-12-14 草稿箱截图）。
 * Chromium 不可用（缺系统库）时跳过，不算失败。
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { scrapeDraftList, matchDraftItem, extractDraftId } from '../src/draft-verify.js';

const fixture = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'draft-box.html')).href;
let browser = null;
let skip = false;

describe('scrapeDraftList（真实 DOM）', () => {
  before(async () => {
    try {
      const { chromium } = await import('playwright');
      browser = await chromium.launch();
    } catch {
      skip = true;
    }
  });
  after(async () => { if (browser) await browser.close(); });

  it('以最内层时长角标为锚抓出每条的标题/时长/链接/ID', async (t) => {
    if (skip) return t.skip('chromium 不可用');
    const page = await browser.newPage();
    await page.goto(fixture);
    const snap = await page.evaluate(scrapeDraftList);
    assert.equal(snap.items.length, 2);
    assert.match(snap.text, /共 2 条内容/);
    const m = matchDraftItem(snap.items, { title: '[中文配音] AI时代的敏捷之心：大象生鱼片与XP', durationS: 1143 });
    assert.equal(m.title_match, true);
    assert.equal(m.duration_match, true);
    assert.equal(extractDraftId(m.item), '7581234567890123456');
    const other = matchDraftItem(snap.items, { title: '[中文配音] 最重要的AI编程建议：用TDD管住智能体', durationS: 856 });
    assert.equal(other.duration_match, true);
    assert.equal(extractDraftId(other.item), null);
  });
});
