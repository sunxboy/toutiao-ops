import { launchBrowser, closeBrowser, sleep, waitForStable, dismissOverlays } from './browser.js';
import { ensureLoggedIn } from './auth-guard.js';
import { collectTopics, topicCapFromText, topicRemainingFromText, TOPIC_INPUT_SELECTOR, summarizeTopicResults } from './topics.js';
import { resolveDeclarations, planDeclarationClicks, summarizeDeclarations, assertNoCollectionInPublishFlow, DECLARATION_LABELS } from './declarations.js';
import { verifyDraftInList, probeVideoDurationS, buildDraftReceipt } from './draft-verify.js';

const UPLOAD_URL = 'https://mp.toutiao.com/profile_v4/xigua/upload-video';

/**
 * 发布视频。
 * 流程：上传视频 -> 等待上传完成 -> 填写基本信息 -> 高级设置 -> 发布/存草稿。
 */
export async function publishVideo(opts) {
  // 去合集（v0.3.11）+ 声明默认不勾任何选项（v0.3.14）；参数错误在开浏览器前拦截
  assertNoCollectionInPublishFlow(opts);
  const requestedDeclarations = resolveDeclarations(opts.declaration);
  const { context, page } = await launchBrowser(opts);
  try {
    await ensureLoggedIn(page);
    await page.goto(UPLOAD_URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await waitForStable(page);
    await sleep(1500, 2500);
    await dismissOverlays(page);

    // ═══════════════════════════════════
    // 第一步：上传视频文件（input 隐藏，直接 setInputFiles）
    // ═══════════════════════════════════
    const fileInput = page.locator('input[type="file"]').first();
    // Upload sub-app can take >30s to mount through the egress bridge;
    // wait for the input to attach instead of relying on setInputFiles' 30s default.
    await fileInput.waitFor({ state: 'attached', timeout: 120000 });
    await fileInput.setInputFiles(opts.file);
    await sleep(2000, 3000);

    await waitForUpload(page);
    await sleep(3000, 5000);
    await waitForStable(page);
    await dismissOverlays(page);

    // ═══════════════════════════════════
    // 第二步：基本信息
    // ═══════════════════════════════════
    await page.locator('text=基本信息').first().waitFor({ timeout: 120000 }).catch(() => {});
    await sleep(500, 1000);

    // ── 标题（上传后自动填入文件名，清空后重新输入）──
    const titleField = page.locator('input[placeholder="请输入 1～30 个字符"]').first();
    await titleField.waitFor({ timeout: 15000 });
    await titleField.click({ force: true });
    await titleField.fill('');
    await sleep(200, 400);
    await page.keyboard.type(opts.title, { delay: 50 + Math.random() * 80 });
    await sleep(500, 800);

    // ── 话题（多话题：--topic 可重复/逗号分隔，--topics 逗号列表）──
    // 逐个填写；applied 只认 DOM 证据（关掉下拉后页面仍显示 #话题 chip），
    // 其余如实进 skipped。平台上限从页面提示文本识别，达到即停。
    const { topics: requestedTopics, rejected: rejectedTopics } = collectTopics(opts);
    const appliedTopics = [];
    const topicSkipReasons = {};
    for (const r of rejectedTopics) {
      console.error(JSON.stringify({ step: 'topic_rejected', raw: r.raw, reason: r.reason }));
    }
    for (const topic of requestedTopics) {
      const capText = await page.evaluate(() => document.body.innerText).catch(() => '');
      const cap = topicCapFromText(capText);
      if (cap != null && appliedTopics.length >= cap) {
        topicSkipReasons[topic] = `platform_cap_${cap}`;
        continue;
      }
      // 实测（2026-12-13）：填入后提示「还可以添加N个话题」，N=0 即达上限
      const remaining = topicRemainingFromText(capText);
      if (remaining === 0) {
        topicSkipReasons[topic] = `platform_cap_${appliedTopics.length}`;
        continue;
      }
      try {
        const topicField = page.locator(TOPIC_INPUT_SELECTOR).first();
        // 填入话题后 input 缩至 2px 宽，点击易超时；优先 focus，失败再 force click
        await topicField.focus({ timeout: 5000 }).catch(async () => {
          await topicField.click({ force: true, timeout: 5000 });
        });
        await sleep(300, 500);
        await page.keyboard.type(topic, { delay: 50 + Math.random() * 80 });
        await sleep(1500, 2500);
        // LOCAL PATCH 2026-12-07: click the exact #topic suggestion; the old
        // generic selector missed and left the dropdown open, blocking publish.
        const suggestion = page.locator(`text="#${topic}"`).first();
        const suggestionVisible = await suggestion.isVisible({ timeout: 8000 }).catch(() => false);
        if (suggestionVisible) {
          await suggestion.click({ force: true, timeout: 5000 });
        } else {
          await page.keyboard.press('ArrowDown');
          await sleep(300, 500);
          await page.keyboard.press('Enter');
        }
        await sleep(800, 1200);
        await page.keyboard.press('Escape').catch(() => {});
        await sleep(300, 600);
        // DOM 证据：下拉关闭后页面文本仍含 #话题，才算 applied
        const confirmed = await page.evaluate(
          (t) => document.body.innerText.includes(`#${t}`), topic).catch(() => false);
        if (confirmed) appliedTopics.push(topic);
        else topicSkipReasons[topic] = 'not_confirmed_in_dom';
      } catch (err) {
        topicSkipReasons[topic] = `fill_failed: ${err.message}`;
        await page.keyboard.press('Escape').catch(() => {});
      }
      console.error(JSON.stringify({ step: 'topic', topic, applied: appliedTopics.includes(topic) }));
    }
    const topicSummary = summarizeTopicResults(requestedTopics, appliedTopics, topicSkipReasons);

    // ── 封面（必填）──
    await handleVideoCover(page, opts.cover);
    await sleep(500, 800);

    // ── 视频简介 ──
    if (opts.description) {
      const descField = page.locator('textarea[placeholder="请输入视频简介"]').first();
      await descField.click({ force: true }).catch(() => {});
      const desc = opts.description.replace(/\\n/g, '\n');
      await descField.fill(desc).catch(async () => {
        await page.keyboard.type(desc, { delay: 40 + Math.random() * 60 });
      });
      await sleep(300, 500);
    }

    // ── 视频生成图文 ──
    if (opts.genArticle) {
      await clickLabel(page, '生成图文');
    }
    await sleep(300, 500);

    // ═══════════════════════════════════
    // 高级设置
    // ═══════════════════════════════════
    // 整片直传（长片不拆分、不绑合集）；高级设置恒展开以设置作品声明
    await expandAdvancedSettings(page);

    // ── 作品声明：默认不勾任何选项（含点掉平台预勾），DOM 实勾核验进回执 ──
    const declarationSummary = await setDeclarations(page, requestedDeclarations);
    console.error(JSON.stringify({ step: 'declarations', ...declarationSummary }));
    await sleep(300, 500);

    // ── 谁可以看 ──
    if (opts.visibility && opts.visibility !== 'public') {
      const labelMap = { fans: '粉丝可见', private: '仅我可见' };
      const label = labelMap[opts.visibility];
      if (label) {
        const radio = page.locator(`text=${label}`).first();
        await radio.scrollIntoViewIfNeeded().catch(() => {});
        await radio.click({ timeout: 5000 }).catch(() => {});
      }
    }
    await sleep(300, 500);

    // ═══════════════════════════════════
    // 发布 / 存草稿
    // ═══════════════════════════════════
    await dismissOverlays(page);

    // 调试截图：发布前状态
    const { getScreenshotDir } = await import('./browser.js');
    const { mkdirSync } = await import('fs');
    const debugDir = getScreenshotDir(opts.account);
    mkdirSync(debugDir, { recursive: true });
    const beforePath = `${debugDir}/video-before-publish-${Date.now()}.png`;
    await page.screenshot({ path: beforePath, fullPage: true });
    console.error(JSON.stringify({ debug_before: beforePath }));

    if (opts.draft) {
      const draftBtn = page.locator('button:has-text("存草稿")').first();
      await draftBtn.scrollIntoViewIfNeeded().catch(() => {});
      await sleep(300, 500);
      await draftBtn.click({ force: true, timeout: 10000 });
    } else {
      // LOCAL PATCH 2026-12-07: exact 发布 button (not 定时发布/发布视频),
      // close any open dropdown first.
      await page.keyboard.press('Escape').catch(() => {});
      await sleep(300, 600);
      const publishBtn = page.getByRole('button', { name: '发布', exact: true }).last();
      await publishBtn.scrollIntoViewIfNeeded().catch(() => {});
      await sleep(300, 500);
      await publishBtn.click({ force: true, timeout: 10000 });
    }

    await sleep(3000, 5000);
    await waitForStable(page);

    // LOCAL PATCH 2026-12-07: verify publish actually left the upload page;
    // a modal left open (cover) previously produced false success.
    for (let i = 0; i < 60 && page.url().includes('upload-video'); i++) {
      await sleep(2500, 3500);
    }

    // 调试截图：发布后状态
    const afterPath = `${debugDir}/video-after-publish-${Date.now()}.png`;
    await page.screenshot({ path: afterPath, fullPage: true });
    console.error(JSON.stringify({ debug_after: afterPath, final_url: page.url() }));

    if (page.url().includes('upload-video')) {
      const bodyText = await page.evaluate(() => document.body.innerText.slice(0, 800)).catch(() => '');
      throw new Error('发布未完成：仍停留在上传页。页面文本：' + bodyText.replace(/\s+/g, ' ').slice(0, 400));
    }

    // v0.3.4：存草稿后进草稿箱按标题+时长核验（平台不回 draft_id）。
    // 核验失败不影响「已存草稿」本身，只如实报 draft_verified:false。
    // v0.3.5 契约：回执草稿字段恒齐全，draft_id 恒 null，
    // 条目 ID 以 draft_item_id 呈现；非草稿路径 draft_verified=null。
    let draft = buildDraftReceipt(null);
    if (opts.draft) {
      const durationS = opts.durationS != null ? Number(opts.durationS) : probeVideoDurationS(opts.file);
      let v;
      try {
        v = await verifyDraftInList(page, {
          title: opts.title,
          durationS,
          screenshotDir: debugDir,
          timeoutMs: 90000,
          pollMs: 2000,
        });
      } catch (err) {
        v = { draft_verified: false, screenshot: null, reason: `verify_error: ${err.message}` };
      }
      console.error(JSON.stringify({ step: 'draft_verify', verified: v.draft_verified, reason: v.reason, screenshot: v.screenshot }));
      draft = buildDraftReceipt(v);
    }

    return {
      success: true,
      action: opts.draft ? 'draft_saved' : 'published',
      title: opts.title,
      url: page.url(),
      ...topicSummary,
      ...declarationSummary,
      // 去合集后恒为 null/false，保留字段兼容旧回执消费者
      collection: { name: null, bound: false },
      ...draft,
    };
  } finally {
    await closeBrowser(context);
  }
}

async function waitForUpload(page) {
  const maxWait = 150 * 60 * 1000; // 2026-12-30 user-confirmed: slow egress ~400KB/s, 2.86GB whole film needs >40min (was 40)
  const start = Date.now();
  let resumeCount = 0;

  while (Date.now() - start < maxWait) {
    const status = await page.evaluate(() => {
      const body = document.body.innerText;
      if (body.includes('上传成功')) return 'done';
      if (body.includes('上传失败')) return 'failed';
      // LOCAL PATCH 2026-12-07: title input appears while still uploading;
      // only 上传成功 counts as done (JV7 false-success at 23/160MB).
      return 'uploading';
    });

    if (status === 'done') return;
    if (status === 'failed') {
      // LOCAL PATCH 2026-12-07: click 继续上传 to resume instead of giving up
      resumeCount += 1;
      console.error(JSON.stringify({ step: 'upload_resume', count: resumeCount, elapsed_s: Math.round((Date.now() - start) / 1000) }));
      if (resumeCount > 30) throw new Error('视频上传失败（续传多次仍失败）');
      const resumeBtn = page.locator('text=继续上传').first();
      await resumeBtn.click({ force: true, timeout: 5000 }).catch(() => {});
      await sleep(5000, 8000);
      continue;
    }
    await sleep(2000, 4000);
  }

  throw new Error('视频上传超时（150 分钟）');
}

/**
 * 确保"高级设置"处于展开状态。
 * 先检查内部元素是否可见，不可见才点击展开，避免误折叠。
 */
async function expandAdvancedSettings(page) {
  const toggle = page.locator('text=高级设置').first();
  await toggle.scrollIntoViewIfNeeded().catch(() => {});
  await sleep(300, 500);

  // 检查高级设置内部的标志性元素是否已经可见
  const alreadyExpanded = await page.locator('text=作品声明').first().isVisible().catch(() => false)
    || await page.locator('text=选择合集').first().isVisible().catch(() => false)
    || await page.locator('text=谁可以看').first().isVisible().catch(() => false);

  if (!alreadyExpanded) {
    await toggle.click({ timeout: 5000 }).catch(() => {});
    await sleep(800, 1200);
    // 验证展开成功
    const expanded = await page.locator('text=作品声明').first().isVisible({ timeout: 5000 }).catch(() => false);
    if (!expanded) {
      // 再试一次
      await toggle.click({ timeout: 5000 }).catch(() => {});
      await sleep(800, 1200);
    }
  }
}

/**
 * 读取作品声明各选项的 DOM 实勾状态。找不到的选项不进 map（未知≠未勾，
 * 由 summarizeDeclarations 如实报未核验）。选择器未经登录态实测（无 cookie），
 * 覆盖原生 checkbox / aria-checked / arco checked class 三种形态。
 */
async function readDeclarationStates(page) {
  return page.evaluate((labels) => {
    const states = {};
    const candidates = [...document.querySelectorAll(
      'label, .arco-checkbox, [class*="checkbox"], [role="checkbox"]')];
    for (const [decl, label] of Object.entries(labels)) {
      const el = candidates
        .filter(c => (c.textContent || '').trim().startsWith(label))
        .sort((a, b) => a.textContent.length - b.textContent.length)[0];
      if (!el) continue;
      const input = el.querySelector('input[type="checkbox"]')
        || (el.tagName === 'INPUT' ? el : null);
      states[decl] = Boolean(
        (input && input.checked)
        || el.getAttribute('aria-checked') === 'true'
        || (input && input.getAttribute('aria-checked') === 'true')
        || /checked/.test(el.className || ''));
    }
    return states;
  }, DECLARATION_LABELS).catch(() => null);
}

async function clickDeclarationLabel(page, decl) {
  const el = page.locator(`text=${DECLARATION_LABELS[decl] || decl}`).first();
  await el.scrollIntoViewIfNeeded().catch(() => {});
  await el.click({ timeout: 3000 });
  await sleep(200, 400);
}

/**
 * 设置作品声明为 requested（默认 []，不勾任何选项）：
 * 先读点击前实勾状态（进回执 declarations_initial_checked，
 * 区分平台预勾与脚本点掉），已勾的请求项不点、未请求的已勾项
 * 全部点掉（含平台预勾），再复读状态汇总回执；
 * 核验不过如实报 declarations_verified=false，不假报。
 */
async function setDeclarations(page, requested) {
  const before = await readDeclarationStates(page);
  const plan = planDeclarationClicks(before, requested);
  for (const decl of [...plan.uncheck, ...plan.check]) {
    try { await clickDeclarationLabel(page, decl); } catch {}
  }
  const after = await readDeclarationStates(page);
  return summarizeDeclarations(requested, after, before);
}

async function handleVideoCover(page, coverPath) {
  // 点击"上传封面"打开封面对话框
  const coverTrigger = page.locator('text=上传封面').first();
  await coverTrigger.click({ timeout: 5000 }).catch(() => {});
  await sleep(1500, 2500);

  if (coverPath) {
    // 用户提供了封面图片 → 切到"本地上传" tab
    try {
      const localTab = page.locator('text=本地上传').first();
      await localTab.click({ timeout: 5000 });
      await sleep(800, 1200);

      // LOCAL PATCH 2026-12-07: set the modal's hidden file input directly;
      // the filechooser click target missed and left the cover modal open.
      let coverSet = false;
      const fileInputs = page.locator('input[type="file"]');
      const inputCount = await fileInputs.count();
      for (let i = inputCount - 1; i >= 0 && !coverSet; i--) {
        try {
          await fileInputs.nth(i).setInputFiles(coverPath);
          coverSet = true;
          console.error(JSON.stringify({ step: 'cover_input_set', index: i, total: inputCount }));
        } catch {}
      }
      if (!coverSet) {
        const [fileChooser] = await Promise.all([
          page.waitForEvent('filechooser', { timeout: 10000 }),
          page.locator('text=点击上传或将文件拖入此区域').first().click({ timeout: 5000 }),
        ]).catch(() => [null]);
        if (fileChooser) {
          await fileChooser.setFiles(coverPath);
          coverSet = true;
        }
      }
      if (coverSet) {
        await sleep(3000, 5000);
      }

      // 点击"下一步"或"确定"
      const nextBtn = page.locator('button:has-text("下一步")').first();
      const nextVisible = await nextBtn.isVisible().catch(() => false);
      if (nextVisible) {
        await nextBtn.click({ timeout: 5000 });
        await sleep(1500, 2500);
      }

      // LOCAL PATCH 2026-12-07: cover editing needs 确定 twice (edit + confirm
      // popup), and the cover upload itself can take minutes on slow egress
      // (tnok modal stuck on 上传中). Wait until the modal actually closes,
      // clicking 确定/确认/完成 whenever one is visible.
      const coverDeadline = Date.now() + 240000;
      while (Date.now() < coverDeadline) {
        const modalOpen = await page.evaluate(() => {
          const t = document.body.innerText;
          return t.includes('保存为模板') || t.includes('封面编辑') || t.includes('本地上传');
        }).catch(() => false);
        if (!modalOpen) break;
        const okBtns = page.locator('button:has-text("确定"), button:has-text("确认"), button:has-text("完成")');
        const n = await okBtns.count();
        for (let i = n - 1; i >= 0; i--) {
          if (await okBtns.nth(i).isVisible().catch(() => false)) {
            await okBtns.nth(i).click({ force: true, timeout: 5000 }).catch(() => {});
            break;
          }
        }
        await sleep(3000, 5000);
      }
      console.error(JSON.stringify({ step: 'cover_modal_wait_done' }));
      await sleep(1000, 2000);
    } catch {
      // 本地上传失败，回退到封面截取
      await useFrameCover(page);
    }
  } else {
    // 没有提供封面 → 使用"封面截取"，默认选第一帧
    await useFrameCover(page);
  }

  // 确保对话框关闭
  await page.keyboard.press('Escape').catch(() => {});
  await sleep(300, 500);
}

async function useFrameCover(page) {
  try {
    await sleep(2000, 3000);

    // 步骤1：点击"下一步" → 进入封面编辑
    const nextBtn = page.locator('text=下一步').first();
    const nextVisible = await nextBtn.isVisible().catch(() => false);
    console.error(JSON.stringify({ step: 'cover', next_visible: nextVisible }));

    if (!nextVisible) {
      console.error('未找到"下一步"按钮，跳过封面设置');
      return;
    }

    await nextBtn.click({ force: true, timeout: 5000 });
    await sleep(3000, 4000);

    // 步骤2：封面编辑页 → 点击底部红色"确定"按钮（触发二次确认弹窗）
    // 使用 Playwright locator（可穿透 Shadow DOM）
    let okCount = await page.locator('text="确定"').count();
    console.error(JSON.stringify({ step: 'editing_ok', ok_count: okCount }));

    // 从最后一个（最上层）开始尝试点击
    let clicked = false;
    for (let i = okCount - 1; i >= 0; i--) {
      const btn = page.locator('text="确定"').nth(i);
      const vis = await btn.isVisible().catch(() => false);
      if (vis) {
        console.error(JSON.stringify({ step: 'editing_ok_click', index: i }));
        await btn.click({ force: true, timeout: 5000 });
        clicked = true;
        break;
      }
    }
    if (!clicked) {
      // 备选：直接试最后一个
      await page.locator('text="确定"').last().click({ force: true, timeout: 5000 }).catch(() => {});
    }
    await sleep(2000, 3000);

    // 步骤3：二次确认弹窗 "完成后无法继续编辑，是否确定完成？" → 点击"确定"
    okCount = await page.locator('text="确定"').count();
    console.error(JSON.stringify({ step: 'confirm_popup', ok_count: okCount }));

    clicked = false;
    for (let i = okCount - 1; i >= 0; i--) {
      const btn = page.locator('text="确定"').nth(i);
      const vis = await btn.isVisible().catch(() => false);
      if (vis) {
        console.error(JSON.stringify({ step: 'confirm_popup_click', index: i }));
        await btn.click({ force: true, timeout: 5000 });
        clicked = true;
        break;
      }
    }
    if (!clicked) {
      await page.locator('text="确定"').last().click({ force: true, timeout: 5000 }).catch(() => {});
    }

    // 步骤4：等待封面图片上传完成（对话框自动关闭）
    console.error(JSON.stringify({ step: 'waiting_cover_upload' }));
    await sleep(3000, 5000);
    // 轮询检查对话框是否关闭（最长等 30 秒）
    const uploadStart = Date.now();
    while (Date.now() - uploadStart < 30000) {
      const dialogVisible = await page.locator('text=封面编辑').first().isVisible().catch(() => false);
      if (!dialogVisible) {
        console.error(JSON.stringify({ step: 'cover_dialog_closed' }));
        break;
      }
      await sleep(2000, 3000);
    }
  } catch (e) {
    console.error(JSON.stringify({ cover_error: e.message }));
  }
}

async function clickLabel(page, labelText) {
  try {
    const el = page.locator(`text=${labelText}`).first();
    await el.click({ timeout: 5000 });
    await sleep(200, 400);
  } catch {}
}

