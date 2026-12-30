# Changelog

## CLI 0.3.15 / SKILL 1.3.15 — 2026-12-30

视频上传等待上限 40→150 分钟（用户 2026-12-30 确认）。慢出口
（约 400KB/s）下 2.86GB 整片（cNn7L4-tmKs，2:15:30）两次撞
40 分钟上限超时、断点续传未见效；`cli/src/publish-video.js`
waitForUpload maxWait 与超时文案两行改 150 分钟后，实测约
28 分钟传完存草稿（draft_verified、声明 [] 核验、10/10 话题）。
npm test 158 全绿。版本号同步 SKILL.md / cli/package.json /
cli/index.js / README.md。

## CLI 0.3.14 / SKILL 1.3.14 — 2026-12-22

作品声明规则变更（用户 2026-12-22「作品声明不要勾选任何选项」，
取代 v0.3.11 的只勾「AI生成」）。先写失败测试
（`test/declarations.test.js` 14 → 22 项）再实现，
npm test 150 → 158 全绿：

1. `cli/src/declarations.js`：`resolveDeclarations` 默认 `[]`
   （未传/空皆不勾任何选项）；显式 `--declaration` 仍支持，
   枚举校验、来源类互斥不变，非法开浏览器前抛错。
2. `publish-video.js`：发布流点掉全部未请求的已勾项
   （默认即含平台预勾在内的任何选项都不留），
   已勾的请求项不点；回执默认
   `declarations_requested/applied/extra_checked` 皆 `[]`。
3. 回执新增 `declarations_initial_checked`：点击前 DOM 实勾列表
   （区分平台预勾与脚本点掉；读不到记 `null`，区别于确无预勾的 `[]`）。
   `declarations_verified=true` 要求复读完整（全部选项都读到）
   且实勾与请求一致、无额外实勾——默认 [] 时空/部分读数
   不是「全未勾」证据，不假报。
4. 文档同步 SKILL.md / README.md / references/publish-video.md；
   `cli/index.js` 版本号对齐 0.3.14（此前滞留 0.3.10）。
   未验证：登录态 live 核验本次未跑（父任务执行）。

## CLI 0.3.13 / SKILL 1.3.13 — 2026-12-21

Gemini review CCMBInWfxms1 文档边角（无代码逻辑变更，npm test 150 全绿）：
README 同步至 v0.3.12 口径——目录树补 declarations.js /
proxy-bridge.js / session-store.js / draft-verify.js，命令表
合集三命令标 deprecated、补 comment delete 与
auth backup/restore/forget；SKILL 易乱码符号改纯文本
（>=/注意/已实测/无图标），防跨环境 UTF-8 渲染乱码。

## CLI 0.3.12 / SKILL 1.3.12 — 2026-12-21

Gemini review DUwSJJhaKMEu 文档修复（无代码逻辑变更，npm test 150 全绿）：
SKILL 命令表去除已移除的 --collection/--create-collection-if-missing
并标 collection 命令 deprecated、文末补版本与参考节；
references/publish-video.md 的 CanAddToAlbum/合集弹窗存量段落
收敛为一行指针到 collection-manage.md；声明逻辑文档与
cli/src/declarations.js 对齐，并注明 declarations_verified
下游门禁（不是 true 不得继续发布流程）。

## CLI 0.3.11 / SKILL 1.3.11 — 2026-12-20

发布流程定稿（用户 + Gemini pqKjm80HLDJn）：声明只勾「AI生成」、
长片整片直传、去分集去合集。先写失败测试
（`test/declarations.test.js` 14 项）再实现，npm test 136 → 150 全绿：

1. 新增 `cli/src/declarations.js`：`resolveDeclarations` 默认
   `['AI生成']`（绝不默认取自站外），枚举校验、来源类互斥
   （取自站外/引用站内/自行拍摄/AI生成 不可并存），非法开浏览器前抛错。
2. `publish-video.js`：高级设置恒展开设声明——先读 DOM 实勾状态，
   已勾不点（防点掉）、平台预勾的非请求项点掉，复读汇总回执
   `declarations_requested/applied/extra_checked/verified`，
   applied/verified 只认实勾核验。整片文件直传，不按 450MB 切分
   （切分仅 Drive 存档）。话题 applied 仍只认页面 DOM 核验。
3. 去合集：`publish video` 移除 `--collection` /
   `--create-collection-if-missing`（传入抛错），回执
   `collection:{name:null,bound:false}` 恒定兼容；
   `collection list|create|add` 独立命令保留但文档标 deprecated。
4. 未验证：登录态草稿声明实勾核验未跑（无 cookie），
   实勾读取覆盖原生 checkbox/aria-checked/arco checked class。

## CLI 0.3.10 / SKILL 1.3.10 — 2026-12-16

晋升#5 `proxy_bridge_not_listening`：代理桥 127.0.0.1:18080 写死无探测，
未监听/假死表现为导航超时易误报登录失效。先写失败测试
（`test/proxy-bridge.test.js` 8 项，注入假 dial）再实现，
npm test 128 → 136 全绿：

1. 新增 `cli/src/proxy-bridge.js`：启动浏览器前 TCP+CONNECT 探测，
   区分 `not_listening`（连接被拒）与 `upstream_dead`（监听但 CONNECT
   非 200/超时，假死）；失败抛 `PROXY_BRIDGE_DOWN`，报错明确指出代理桥
   问题、重启路径（`~/workspace/dub-toutiao-chain-20261206/proxybridge.py`，
   `TOUTIAO_OPS_PROXY_BRIDGE_SCRIPT` 可覆盖）与直连逃生口。
2. `TOUTIAO_OPS_PROXY` 覆盖桥地址、`off` 直连不探测；自动重启默认关，
   仅显式 `TOUTIAO_OPS_PROXY_AUTORESTART=1` 时启动桥脚本并复探一次，
   永不静默杀已有进程。auth check 的代理错误分类同步识别中文「代理」。
3. 真实探测验证：当前桥未监听时正确返回 `not_listening`。
未验证：桥正常监听+上游通的 live CONNECT（本次桥未运行，未启动它做联调）。

## CLI 0.3.9 / SKILL 1.3.9 — 2026-12-16

晋升#4 `toutiao_auth_check_timeout_no_session`：auth check 无本地会话
时先启动浏览器导航等 120s 超时、加密备份恢复只在首次未登录后触发、
超时异常无分类。先写失败测试（session-store 新增 7 项）再实现，
npm test 121 → 128 全绿：

1. **本地会话预检快速失败**：`hasLocalSession` 查账号 browser-data
   存在且非空。无本地会话不启动浏览器：有加密备份先恢复再检查一次，
   无备份/`--no-restore` 立即回 `reason=no_local_session` 并提示新 cookie。
2. **错误分类**：`classifyCheckError` 区分 `proxy_error`（ERR_PROXY/
   ERR_TUNNEL）/`network_error`/`timeout`/`unknown_error`；连接类失败
   分类返回、不误报会话失效、不做无谓备份恢复。确认未登录回
   `reason=session_invalid` 才走备份恢复。
3. auth check 导航时限 120s → 45s（登录流程仍 120s）；
   `cli/index.js` 版本号 0.3.7 与 package.json 0.3.8 不一致一并对齐 0.3.9。
未验证：无真实登录联调（无 cookie），分类与预检为单测口径。

## CLI 0.3.8 / SKILL 1.3.8 — 2026-12-16

Gemini 复查（share.gemini.google/aGMXbwzy4EXP）三点收口，
npm test 108 → 121 全绿（先写失败测试
`test/comment-capture-pagination.test.js` 再实现）：

1. **监听窗口收紧**：此前 post/delete 只对 POST 路径诊断做了
   点击后过滤，响应数组本身未加保护，页面加载阶段含 comment
   的 POST 可能混入提交/删除核验；delete 刷新复查阶段同理。
   新增 `createCaptureWindow()`：post 点击提交时 begin，delete
   点击删除前 begin、确认完成后 end（finally 保证刷新前关闭，
   点击失败亦关闭），窗口外 POST 一律不捕获。
2. **老作品翻页查找**：`resolveOwnContent` 此前只查 mp_provider
   首页 10 条。新增 `searchOwnContent`/`searchOwnContentPages`
   跨页查找（找到即停；空页/重复页/无下一页终止），
   `comment post --max-pages <n>` 透传（默认 5、上限 20），
   回执新增 `own_search_pages`，未找到报错报告已翻页数与
   终止原因并建议加大上限或改用 `--url`。mp_provider 分页
   参数无实测确据，不编造接口参数，走页面分页控件触发请求
   再拦截；翻页选择器未经 live 验证（本次无登录态）。
3. **支持范围收紧（用户 2026-12-16 定）**：comment post/delete
   仅支持视频作品、纯文字评论（不支持图片/表情包等富媒体）；
   图文/微头条作品暂不支持（非待实测，待用户决定再开），
   `--url`/`--type`/`--article-id` 解析出非视频类型均入口
   快速失败，不尝试未验证选择器。Gemini 第 2 点据此关闭。
   仍未验证：发评接口响应字段与 commentId 提取、500 字
   上限、翻页选择器——视频页下次真发借
   `post_paths_seen`/`api_response_fields` 补齐。

## CLI 0.3.7 / SKILL 1.3.7 — 2026-12-16

真发测试评论闭环（用户指定仅我可见视频 7719421508191388189，
随机内容带唯一标记，发表核验后删除；npm test 92 → 108 全绿，
先写失败测试 `test/comment-delete.test.js` 再实现）：

1. **comment post 真实提交实测**：评论实际发表成功（前台截图
   可见、评论数 1），但回执误报 `comment_verified=false`
   （`no_api_or_dom_evidence`）：发评接口拦截未捕获响应，DOM
   回退只看「首条」选择器命中抽屉头部。修复：DOM 核验扫描
   评论区全部条目文本并去空白比较（innerText 折行）；接口
   拦截改读响应文本自行 JSON.parse（删除端点实测
   `/browser/2/comment/v1/delete_comment/`，其响应未被 json
   content-type 过滤捕获）；未核验回执新增 POST 路径诊断
   （仅 pathname）。发评接口响应字段/commentId 本次仍未
   捕获，回执 `commentId` 如实 `null`。
2. **新子命令 `comment delete`**：`--url` 必填，
   `--comment-id`/`--content` 片段二选一互斥，`--dry-run`/
   `--headless`。以「删除」入口为锚点提取候选条目，作者为
   自己且唯一命中才删（多条/作者不一致/作者未知拒绝）；
   确认弹窗实测「确定删除此评论？」+「确认」按钮（只点可见
   确认/确定，绝不误点评论区「删除」字样）；`deleted` 只在
   删除后刷新页面复查标记消失时 true。实测删净（刷新后
   「暂无评论」）。

## CLI 0.3.6 / SKILL 1.3.6 — 2026-12-15

依据 2026-12-15 Gemini 分享建议（share.gemini.google/OYhiVX2lH4KE），
经仓库实况逐项核对后实施（npm test 62 → 91 全绿，先写失败测试
`test/comment-post.test.js` 再实现）：此前 comment 命令组只有
list/reply/like，reply 依赖先选中已有评论，无法在自己作品下发一级
评论（自评/抢沙发）；publish 三命令也无自动自评（且不强耦合：
发布后有审核延迟）。

1. **新子命令 `comment post`**：`--article-id <id> --content "..."`
   （推荐，经自己作品列表解析精确前台 URL 与状态）或
   `--url https://www.toutiao.com/article/<id>/ --content "..."`，
   二选一必填、互斥校验；`--type article|video|weitoutiao` 仅
   article-id 列表未找到时兜底拼 URL；`--dry-run` 走到定位评论框+
   验证登录态/归属即停不提交；`--headless` 可选。`--content` 必填
   非空、保守上限 500 字（仓库/平台无确据，未实测，联调后回填）。
2. **执行流程**（`cli/src/comment-manage.js` 新增 `postComment`）：
   前台页面浏览器自动化（复用 browser.js/auth-guard.js），绝不用
   browserFetch 伪造发评接口（签名与风控）；审核中/草稿/未通过/
   仅我可见快速失败；`--url` 校验 toutiao.com 域名，作者 ID 与
   meta.json userId 不一致拒绝、无法核验如实
   `ownership_verified=false`；导航前注册发评接口拦截，滚动触发
   懒加载，多选择器回退定位一级评论框（配置数组），中文整段
   insertText，提交前确认按钮 disabled 已解除；双重核验（接口
   业务字段优先，DOM 回退）；风控/滑块/未登录截图报错并提示去掉
   `--headless` 手动过验证。
3. **回执诚实契约**（沿用 v0.3.5 精神）：`action="comment_post"`，
   `commentId` 拿不到显式 `null` 永不编造，`comment_verified` 只在
   API/DOM 核验通过时 true，未核验 `success=false` 并提示勿重复
   提交；dry-run 明确 `dry_run=true/submitted=false`。
4. **content-manage 归一化**：`listContent()` 回执增量新增
   `normalized_items`（itemId/groupId/title/type/status/url，原字段
   保留、`items/count` 不变）；导出 `resolveOwnContent(page, id)`、
   `buildContentUrl`、`normalizeContentItem`、`extractContentItems`、
   `findOwnContent`、`commentBlockReason` 供评论模块复用。

联调（同日稍晚，用户提供登录态，dry-run 未真实发表任何评论）：
视频页选择器已 live 验证并回填——评论按钮
`.video-action-button.comment` 点开 `.ttp-comment-wrapper` 抽屉，
输入框 `div.comment-textarea[contenteditable=true]`，提交
`button.submit-btn`（未填 class 含 disable；insertText 后须补真实
按键才解除，已处理），试填后清空 `submit_enabled_after_fill=true`。
作品列表真实接口为 `/api/feed/mp_provider/v1/`（assembleCell/
itemCell/articleBase），归一化已按实测形状修正；
`reviewInfo.status=3`=仅我可见（即使 itemStatus=20），
`--article-id` 拦截实测通过。作者链接为 token 形式无数字 ID，
归属核验回退昵称比对并以 `ownership_method` 标注。图文/微头条页
与发评接口字段仍未验证。旧命令与旧回执字段全部保留。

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
