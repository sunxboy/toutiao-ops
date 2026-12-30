---
name: 今日头条运营大师
description: 今日头条创作者平台全流程运营自动化。支持多账号管理、登录管理、文章/视频/微头条发布、作品管理、评论管理、数据分析、创作灵感获取。使用浏览器自动化模拟真人操作发布内容，浏览器内 API 获取数据。当用户需要运营头条号、发布内容、查看数据或管理评论时使用此技能。
version: 1.3.15
icon: 📰
metadata:
  clawdbot:
    emoji: 📰
    requires:
      bins:
        - node
---

# 今日头条运营技能

完整的头条号运营自动化工具，支持多账号管理，覆盖内容发布、数据分析、评论互动全流程。

## 首次使用

1. 全局安装 CLI 工具：`npm install -g @openclaw-cn/toutiao-ops`
2. 安装完成后会自动下载 Chromium 浏览器，若失败则手动执行：`npx playwright install chromium`
3. 登录：`toutiao-ops auth login`（首次需手动扫码）；已在浏览器登录时也可用 `toutiao-ops auth login --cookies <cookies.txt>` 导入 Netscape 格式登录态，无需扫码

## 多账号

所有命令支持 `--account <name>` 全局参数，省略时使用 `default` 账号。

```bash
# 登录第二个账号
toutiao-ops --account work auth login

# 用指定账号发布文章
toutiao-ops --account work publish article --title "..."

# 查看所有账号
toutiao-ops auth list
```

每个账号的浏览器会话独立隔离，互不影响。

## 执行规则

- 任何操作前先执行 `toutiao-ops auth check` 确认登录状态（CLI >=0.3.9 快速失败口径：无本地会话不启动浏览器——有加密备份先恢复再检查、无备份立即回 `reason=no_local_session`；代理/网络/超时回 `reason=proxy_error|network_error|timeout` 不误报会话失效；确认未登录回 `reason=session_invalid` 并尝试备份恢复，回执 `restored_from_backup`）
- 恢复失败仍未登录（回执提示需要新 cookie）时，再执行 `toutiao-ops auth login`（扫码，或 `--cookies <文件>`），将输出的二维码截图展示给用户扫码
- 发布类操作使用浏览器自动化（模拟真人），数据类操作使用浏览器内 API
- **文章标题必须控制在 2~30 个字以内**，超出会被自动截断。生成标题时务必精炼，确保不超过 30 字
- **发布文章时，正文内容应使用 Markdown 格式编写**（默认 `--format markdown`），CLI 会自动将 Markdown 渲染为富文本并粘贴到编辑器，实现标题、加粗、列表、表格、引用等专业排版
- 所有命令输出 JSON 格式，方便解析

## 模块索引

执行前先读取对应模块文档：

- 登录与会话管理 -> `references/auth.md`
- 文章发布（支持 Markdown 富文本排版） -> `references/publish-article.md`
- 视频发布 -> `references/publish-video.md`
- 微头条发布 -> `references/publish-weitoutiao.md`
- 作品管理 -> `references/content-manage.md`
- 评论管理 -> `references/comment-manage.md`
- 作品数据分析（含单个作品详细数据） -> `references/analytics-works.md`
- 粉丝数据分析（含分布数据 + 粉丝偏好） -> `references/analytics-fans.md`
- 收益数据分析（支持图文/视频收益筛选） -> `references/analytics-income.md`
- 创作灵感（创作活动 + 热点推荐） -> `references/inspiration.md`
- 合集管理（list/create/add、合集封面、入集资格限制） -> `references/collection-manage.md`

## 命令速查

| 命令 | 说明 |
|------|------|
| `toutiao-ops auth check` | 检测登录状态 |
| `toutiao-ops auth login` | 扫码登录（输出二维码截图路径，需展示给用户） |
| `toutiao-ops auth login --cookies <文件>` | 导入 Netscape 格式 Cookie 文件登录（无需扫码，适合无显示器环境） |
| `toutiao-ops auth logout` | 清除指定账号的登录缓存（不删加密备份；要连备份一起删用 `auth forget`） |
| `toutiao-ops auth backup` | 把 `~/.toutiao-ops` 用 openssl AES-256 加密备份到 `/workspace/work/hws/.secrets/toutiao-session.enc`（0600；密钥单独存 `toutiao.key` 0600，首次自动生成）；`auth login` 成功后自动执行 |
| `toutiao-ops auth restore` | 从加密备份恢复会话目录（`auth check` 未登录时自动尝试，`--no-restore` 关闭） |
| `toutiao-ops auth forget` | shred 删除加密备份与密钥 |
| `toutiao-ops auth list` | 列出所有已保存的账号 |
| `toutiao-ops publish article --title "..." --content "..."` | 发布文章（默认 Markdown 富文本排版，支持 --format / --content-file / --cover-mode 等） |
| `toutiao-ops publish video --title "..." --file "path"` | 发布视频（--topic 可重复/逗号分隔、--topics 列表、--declaration 默认不勾任何选项、--cover / --gen-article / --visibility 等；--collection 已移除传入抛错，整片直传不绑合集） |
| `toutiao-ops collection list` | 列出合集（deprecated，发布流不调用；平台接口含真实集数，2026-12-13 登录态实测） |
| `toutiao-ops collection create <name>` | 创建合集（deprecated；1-20 字，同名幂等；--description 简介、--cover 封面 1280x720，未实测） |
| `toutiao-ops collection add <合集> <作品ID...>` | 作品加入合集（deprecated；逐个 DOM 核验，未实测） |
| `toutiao-ops publish weitoutiao --content "..."` | 发布微头条（支持 --images / --topic / --first-publish / --declaration 等） |
| `toutiao-ops content list` | 查看作品列表（支持 --type / --status） |
| `toutiao-ops comment list` | 查看评论列表（支持 --with-replies 获取子评论） |
| `toutiao-ops comment post --article-id "..." --content "..."` | 在自己已发布作品下发一级评论（自评/抢沙发；或 --url 二选一，--dry-run 先行；视频页已实测，见下） |
| `toutiao-ops comment delete --url "..." --content "标记"` | 删除自己的一条一级评论（或 --comment-id 二选一；作者核对+唯一命中才删，删后刷新复查） |
| `toutiao-ops comment reply --comment-id "..." --content "..."` | 回复评论（支持 ID / 内容片段 / 序号定位） |
| `toutiao-ops comment like --comment-id "..."` | 点赞评论（支持 ID / 内容片段 / 序号定位） |
| `toutiao-ops analytics works` | 作品数据概览（支持 --type article / video / weitoutiao） |
| `toutiao-ops analytics fans` | 粉丝数据（含性别/年龄/地域/机型价格分布 + 粉丝偏好） |
| `toutiao-ops analytics income` | 收益数据（支持 --type article / video） |
| `toutiao-ops analytics content-detail` | 单个作品详细数据（支持 --content-id / --content-type） |
| `toutiao-ops inspiration` | 创作灵感（支持 --type activity / hotspot） |

## 通用选项

- `--account <name>`：指定账号（默认 default），加在 `toutiao-ops` 后、子命令前
- `--headless`：无头模式运行（默认有头模式）

## 一级自评 comment post / delete（CLI v0.3.6 新增、v0.3.7 真发+删除闭环实测、v0.3.8 监听窗口+翻页）

- `comment post --article-id <id> --content "..."`（推荐：经自己作品列表解析精确前台 URL 与状态，审核中/草稿/未通过/仅我可见快速失败）或 `--url https://www.toutiao.com/article/<id>/ --content "..."`，二选一互斥；`--type article|video|weitoutiao` 仅 article-id 列表未找到时兜底拼 URL；`--max-pages <n>` 作品列表翻页查找上限（老作品不在首页 10 条时，默认 5、上限 20，翻页控件选择器未 live 验证，回执 `own_search_pages` 报告实际翻页数）；`--dry-run` 只定位评论框+验证登录态/归属不提交；`--headless` 可选。`--content` 必填非空、保守上限 500 字（平台上限无确据、未实测）。
- 只对**已发布公开**作品发评；与 `publish` 三命令不耦合（发布后有审核延迟，自动自评会撞审核/仅我可见，须等公开后单独执行）。
- 回执诚实契约（沿用 v0.3.5 精神）：`action="comment_post"`，`commentId` 拿不到显式 `null` 永不编造，`comment_verified` 只在发评接口拦截确认或 DOM 回退确认（输入框清空+首条含刚发文本）时 true，未核验时 `success=false` 且提示勿重复提交；`--url` 路径归属无法核验时 `ownership_verified=false` 如实标注，作者 ID 与账号 userId 不一致直接拒绝。dry-run 回执 `dry_run=true/submitted=false`。
- `comment delete --url "..." --content "<片段/唯一标记>"`（或 `--comment-id` 二选一，`--dry-run` 只定位）：只删作者为自己且唯一命中的一条，多条命中/作者不一致拒绝；走评论区「删除」+确认弹窗「确定删除此评论？确认」，`deleted` 只在删除后刷新复查标记消失时 true。
- 联调状态（2026-12-15 dry-run + 2026-12-16 真发测试评论→删除闭环，视频页）：**视频页已验证**——点 `.video-action-button.comment` 打开 `.ttp-comment-wrapper` 抽屉，输入框 `div.comment-textarea[contenteditable=true]`，提交 `button.submit-btn`（未填 class 含 disable；insertText 后须补真实按键才解除，CLI 已处理），试填后清空、`submit_enabled_after_fill=true`；`--article-id` 对仅我可见作品（reviewInfo.status=3）快速失败实测通过。真发实测：评论实际发表成功但旧核验误报未核验（API 拦截未捕获、DOM 只看首条命中抽屉头部），v0.3.7 已修 DOM 扫描评论区全部条目+去空白比较、拦截改读响应文本解析 JSON 并在回执带 POST 路径诊断；删除端点实测 `/browser/2/comment/v1/delete_comment/`，删后刷新「暂无评论」核验通过。发评接口响应字段/commentId 提取仍未实测捕获（回执 commentId 如实 null，视频页下次真发可补）。支持范围（2026-12-16 用户定）：仅支持视频作品、纯文字评论（不支持图片/表情包等富媒体）；图文/微头条作品暂不支持（非待实测，待用户决定再开），入口快速失败。v0.3.8 收紧响应监听窗口：post 只捕获点击提交后的 POST、delete 只捕获点击删除至确认完成之间的 POST，页面加载/刷新阶段的 comment POST 不混入核验判断。风控/滑块时截图存账号 screenshots 目录，去掉 `--headless` 手动过验证。详见 `references/comment-manage.md`。

## 多话题、作品声明与去合集（声明 v0.3.14 规则变更 2026-12-22；去合集 v0.3.11 定稿 2026-12-20；多话题 2026-12-13 实测）

- 视频多话题：`--topic A --topic B`、`--topic "A,B"`、`--topics "A,B,C"` 可混用，去重后逐个填写（精确 `#话题` 联想点击，Enter 回退，Escape 关下拉）。结果回执 `topics_requested / topics_applied / topics_skipped`：applied 只认 DOM 证据（下拉关闭后页面仍显示 `#话题`），达到页面提示的平台上限即停，其余如实进 skipped 并带原因。
- 作品声明（v0.3.14，2026-12-22 用户规则变更，取代 v0.3.11 的只勾「AI生成」）：默认不勾选任何选项，平台预勾项一律点掉；`--declaration` 显式指定仍支持，校验枚举与来源类互斥（取自站外/引用站内/自行拍摄/AI生成 不可并存），非法在开浏览器前抛错。设置时先读点击前 DOM 实勾状态进回执 `declarations_initial_checked`（区分平台预勾与脚本点掉；读不到记 null，区别于确无预勾的 []）：已勾的请求项不点（防点掉）、未请求的已勾项全部点掉，复读后回执 `declarations_requested/initial_checked/applied/extra_checked/verified`（默认三者 requested/applied/extra_checked 皆 []），applied/verified 只认实勾核验——verified=true 要求复读完整（全部选项都读到）且实勾与请求一致、无额外实勾，读不到/不完整如实 verified=false。选择器覆盖原生 checkbox/aria-checked/arco checked class。
- 去合集（v0.3.11）：长片整片直传头条（不按 450MB 切分，切分仅 Drive 存档），`publish video` 不再接受 `--collection`/`--create-collection-if-missing`（传入抛错）；回执 `collection:{name:null,bound:false}` 恒定保留兼容。`collection list|create|add` 独立命令保留但 deprecated，发布流不调用。
- 合集平台限制（CanAddToAlbum 等存量合集事项）见 `references/collection-manage.md`，发布流不涉及。
- 注意：存草稿平台不返回 `draft_id`（5 条任务复现）。CLI >=0.3.4 存草稿后进草稿箱，等列表加载完成（非 0 条占位），按标题+时长定位该条并截图。**v0.3.5 回执契约**：`draft_id` 恒为 `null`（显式字段，永不编造、永不拿条目 ID 冒充），列表里取到的条目 ID 以 `draft_item_id` 呈现；回执字段 `draft_id/draft_item_id/draft_verified/draft_screenshot/draft_box_url/draft_verification` 恒齐全，下游 `publish_result` 可原样抄录。草稿路径 `draft_verified` 恒 boolean（核验失败/异常为 false，不得据此进已核验状态，更不等于已发布），非草稿路径为 `null`（不适用）；`draft_verification` 证据字段恒齐全（title_match/duration_match/expected_duration/matched/same_title_count/list_count/reason，缺失如实 null/false）。图文/微头条草稿未做草稿箱核验，`draft_verified:false` + reason `draft_box_not_verified`。时长默认 ffprobe 读 `--file`，可 `--duration-s` 指定。

## 登录态持久化（CLI v0.3.4，2026-12-14）

- 沙箱重置会清空 `~/.toutiao-ops`。`auth login` 成功后自动把会话目录（排除浏览器缓存/锁文件/截图）tar.gz 后 `openssl enc -aes-256-cbc -pbkdf2 -iter 200000` 加密到 `/workspace/work/hws/.secrets/toutiao-session.enc`（0600），密钥单独存 `/workspace/work/hws/.secrets/toutiao.key`（0600，首次自动生成），目录 0700 并自带 `*` 的 `.gitignore`。`TOUTIAO_OPS_SECRETS_DIR` / `TOUTIAO_OPS_DIR` 可覆盖路径。
- `auth check`（v0.3.9 晋升#4）：先本地会话预检（browser-data 存在且非空）。无本地会话 → 不启动浏览器，有备份先恢复再检查一次，无备份/`--no-restore` 立即 `reason=no_local_session` 提示新 cookie；有本地会话但导航抛代理/网络/超时异常 → `reason=proxy_error|network_error|timeout` 分类返回、不做无谓恢复；确认未登录 `reason=session_invalid` 才备份恢复再检查，恢复失败或备份会话也过期才提示需要新 cookie。auth check 导航时限 45s（登录流程仍 120s）。
- 代理桥探测（v0.3.10 晋升#5）：启动浏览器前探测本地 CONNECT 桥（默认 `127.0.0.1:18080`，`TOUTIAO_OPS_PROXY` 可覆盖、`off` 直连）：TCP+CONNECT 区分未监听 `not_listening` 与假死 `upstream_dead`（监听但上游不通），失败抛 `PROXY_BRIDGE_DOWN` 并给出重启路径（`proxybridge.py`），不误报登录失效、不静默杀进程；仅显式 `TOUTIAO_OPS_PROXY_AUTORESTART=1` 时自动启动桥脚本并复探一次。
- `.secrets` 不进 git（仓库 `.gitignore` 排除 `.secrets/`、`*.enc`、`*.key`）、不上传 Drive、日志只打印路径与字节数，绝不打印会话或密钥内容。`auth forget` 用 shred 删除。
- 已实测：多话题 --topics 已登录态实测（2026-12-13）：平台上限 10 个，10 话题逐个填写 DOM 核验全过（input 选择器 arco-input-tag-input）。
- 加密备份同步边界：跨机/跨沙箱同步时只同步 `.enc` 加密备份文件本身，密钥 `toutiao.key` 必须走单独安全通道传递，绝不与 `.enc` 同包/同仓/同云盘目录（同处即等于明文会话）。

## 版本与参考

- 当前版本：CLI v0.3.15 / SKILL v1.3.15（2026-12-30 视频上传等待上限 40→150 分钟，多 GB 整片慢出口不再超时，用户确认；2026-12-22 作品声明默认不勾任何选项，取代只勾「AI生成」；回执新增 `declarations_initial_checked`。声明逻辑以 `cli/src/declarations.js` 为准——默认 []、显式指定来源类互斥、回执 `declarations_verified` 只认完整 DOM 实勾核验）。
- 发布视频细节见 `references/publish-video.md`；合集（deprecated）见 `references/collection-manage.md`；评论见 `references/comment-manage.md`。
