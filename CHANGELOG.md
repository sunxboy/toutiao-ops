# Changelog

## CLI 0.3.5 / SKILL 1.3.5 — 2026-12-15

依据 2026-12-15 iQyg-KypKAA 两集草稿 Stage 8 复盘，draft-id-not-returned
同签名 5 条任务复现，经用户批准晋升（npm test 55 → 62 全绿，先写失败
契约测试 `test/draft-receipt-contract.test.js` 再实现）：

1. **`draft_id` 恒 null 显式契约**：平台存草稿不返回 draft_id，此前列表里
   取到的 pgc/item ID 被放进 `draft_id`，与真实 draft_id 混淆。现
   `draft_id` 恒为 `null`，条目 ID 改名 `draft_item_id` 作为核验证据。
2. **证据字段规范化**：新函数 `normalizeDraftVerification`，所有分支
   （匹配/不匹配/列表未加载/核验异常/空输入）产出字段恒齐全的
   `draft_verification`（draft_verified/draft_id/draft_item_id/screenshot/
   title_match/duration_match/expected_duration/matched/same_title_count/
   list_count/reason），缺失如实 null/false；旧式带入的 draft_id 自动
   迁移到 draft_item_id。
3. **回执字段完整性**：新函数 `buildDraftReceipt`，视频/图文/微头条回执
   恒含 `draft_id/draft_item_id/draft_verified/draft_screenshot/
   draft_box_url/draft_verification`，下游 publish_result 可原样抄录。
   草稿路径 draft_verified 恒 boolean（失败/异常 false，不冒充已核验、
   不冒充已发布），非草稿路径 null（不适用）；图文/微头条草稿未做
   草稿箱核验，如实 false + reason `draft_box_not_verified`。

旧参数与旧回执字段全部保留，只新增 `draft_item_id`；直发路径行为不变。

## CLI 0.3.4 / SKILL 1.3.4 — 2026-12-14

依据 2026-12-14 三条配音任务（bDLdZIAjH5Y / RGCMoDIJC8M / ii_rLjQfjp0）Stage 8
复盘，经用户批准晋升 2 项（npm test 35 → 55 全绿，先写失败测试再实现）：

1. **存草稿核验**（draft-id-not-returned，4 次复现）：`publish video --draft`
   存后进入草稿箱，等列表加载完成（非 0 条占位，连续两次快照一致，最长 90 秒），
   按标题 + 时长（±2s；默认 ffprobe 读 `--file`，可 `--duration-s`）定位该条并整页截图，
   回执新增 `draft_verified`、`draft_screenshot`、`draft_box_url`、`draft_verification`；
   能从条目链接/属性取到 ID 才返回 `draft_id`，否则如实 `null`。核验失败不影响草稿已保存。
   新模块 `src/draft-verify.js`（以最内层时长角标为锚抓取条目，真实 Chromium 合成 DOM 测试）。
2. **登录态持久化**（sandbox_reset_wipes_toutiao_session，2 次复现）：新模块
   `src/session-store.js`。`auth login` 成功后自动把 `~/.toutiao-ops`（排除浏览器缓存/锁/截图）
   用 `openssl enc -aes-256-cbc -pbkdf2 -iter 200000` 加密备份到
   `/workspace/work/hws/.secrets/toutiao-session.enc`（0600），密钥单独存
   `/workspace/work/hws/.secrets/toutiao.key`（0600，首次自动生成），目录 0700；
   `auth check` 未登录先从备份恢复再检查（`--no-restore` 关闭），恢复失败才提示需要新 cookie；
   新增 `auth backup|restore|forget`（forget 用 shred）。`.gitignore` 排除 `.secrets/`、`*.enc`、`*.key`；
   日志只打印路径与字节数。`TOUTIAO_OPS_DIR` / `TOUTIAO_OPS_SECRETS_DIR` 可覆盖路径。
3. `index.js` 版本号与 package.json 对齐为 0.3.4（此前 index.js 仍显示 0.3.2）。

旧参数与旧回执字段全部保留（发布直发路径不变；`draft_id` 字段仍在）。

## CLI 0.3.3 / SKILL 1.3.3 — 2026-12-13

多话题、合集 list/create/add、代理/CDN 本地补丁（详见 README「CLI v0.3.3」）。
