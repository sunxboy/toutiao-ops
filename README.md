# toutiao-ops — 今日头条运营技能包

面向 AI Agent 的今日头条创作者平台全流程运营自动化技能包。让 Agent 完全代理人类完成头条号日常运营。

## 项目定位

这是一个 **AI Agent 技能包**（Skill），遵循 [Agent Skill 规范](https://clawd.org.cn/tools/creating-skills.md)。Agent 通过读取 `SKILL.md` 了解可用命令，读取 `references/` 下的模块文档了解具体参数和用法，然后调用 `cli/` 下的 CLI 工具执行操作。

**同时**，`cli/` 目录也是一个独立的 npm 包 [`@openclaw-cn/toutiao-ops`](https://www.npmjs.com/package/@openclaw-cn/toutiao-ops)，可以脱离 Agent 单独使用。

## 功能覆盖

```
┌─ 账号管理 ─── 多账号登录 / QR 扫码 / 会话持久化 / 账号切换
│
├─ 内容发布 ─── 文章（封面/首发/合集/声明）
│              视频（封面/话题/生成图文/可见性）
│              微头条（多图/话题/首发/声明）
│
├─ 内容管理 ─── 作品列表 / 类型筛选 / 状态筛选
│
├─ 评论互动 ─── 评论列表 / 子评论 / 回复评论 / 点赞评论
│
├─ 数据分析 ─── 作品数据（按类型筛选）
│              粉丝画像（性别/年龄/地域/机型价格/偏好）
│              收益数据（总览/图文/视频）
│              单个作品详细数据
│
└─ 创作灵感 ─── 创作活动 / 热点推荐
```

## 技术方案

| 操作类型 | 实现方式 | 原因 |
|----------|----------|------|
| 内容发布 | Playwright 浏览器自动化 | 模拟真人操作，避免被判定机器发布 |
| 评论互动 | Playwright 浏览器自动化 | 避免直接 POST 触发风控 |
| 数据读取 | 浏览器内 `fetch()` / API 拦截 | 复用浏览器 Cookie，获取结构化 JSON |
| 图表数据 | React Fiber 树提取 | 从 echarts 图表中提取原始数据 |

### 反检测

- `playwright-extra` + stealth 插件隐藏自动化特征
- 持久化浏览器上下文保留真实指纹
- 随机延迟 + 逐字输入模拟人类节奏
- 主动关闭弹窗、拒绝地理位置权限

## 项目结构

```
toutiao-ops/
├── SKILL.md                    # Agent 技能入口（元数据 + 命令索引）
├── README.md                   # 项目说明（本文件）
├── .gitignore
│
├── references/                 # 各模块详细文档
│   ├── auth.md                 # 登录与会话管理
│   ├── publish-article.md      # 文章发布
│   ├── publish-video.md        # 视频发布
│   ├── publish-weitoutiao.md   # 微头条发布
│   ├── content-manage.md       # 作品管理
│   ├── comment-manage.md       # 评论管理（列表/一级自评/回复/点赞）
│   ├── analytics-works.md      # 作品数据 + 单个作品详情
│   ├── analytics-fans.md       # 粉丝数据（含四大分布 + 偏好）
│   ├── analytics-income.md     # 收益数据
│   ├── collection-manage.md    # 合集管理（list/create/add、封面、入集资格）
│   └── inspiration.md          # 创作灵感（活动 + 热点）
│
└── cli/                        # CLI 工具（npm: @openclaw-cn/toutiao-ops）
    ├── package.json
    ├── README.md               # npm 包文档
    ├── index.js                # 命令入口
    └── src/
        ├── browser.js          # 浏览器启动、反检测、工具函数
        ├── auth.js             # 登录/登出/账号管理
        ├── cookie-file.js      # Netscape Cookie 文件解析（Cookie 登录）
        ├── auth-guard.js       # 登录状态守卫
        ├── publish-article.js  # 文章发布自动化
        ├── publish-video.js    # 视频发布自动化
        ├── publish-weitoutiao.js # 微头条发布自动化
        ├── content-manage.js   # 作品列表
        ├── comment-manage.js   # 评论列表/一级自评/回复/点赞
        ├── analytics.js        # 数据分析（作品/粉丝/收益/单作品）
        ├── collection-manage.js # 合集管理（list/create/add，deprecated）
        ├── topics.js           # 多话题解析/校验/回执汇总
        ├── declarations.js         # 作品声明解析/校验（默认不勾任何选项，v0.3.14）
        ├── proxy-bridge.js         # 本地代理桥探测（v0.3.10）
        ├── session-store.js        # 登录态加密备份/恢复（v0.3.4）
        ├── draft-verify.js         # 存草稿后草稿箱核验（v0.3.4，draft_id 恒 null）
        └── inspiration.js      # 创作灵感
```

## 安装

### 作为 npm 包使用

```bash
npm install @openclaw-cn/toutiao-ops
npx toutiao-ops auth login
```

### 作为 Agent 技能使用

```bash
cd cli && npm install && npx playwright install chromium
```

Agent 读取 `SKILL.md` 获取命令列表，读取 `references/*.md` 获取参数说明。

## 快速开始

```bash
# 登录（首次需手机扫码；已在浏览器登录时也可用 Cookie 文件登录，无需扫码）
npx toutiao-ops auth login
npx toutiao-ops auth login --cookies cookies.txt

# 发布文章
npx toutiao-ops publish article --title "AI 前沿" --content "内容..."

# 发布视频
npx toutiao-ops publish video --title "探险记" --file video.mp4

# 发布微头条
npx toutiao-ops publish weitoutiao --content "今日分享" --images "img.jpg"

# 查看评论并回复
npx toutiao-ops comment list
npx toutiao-ops comment post --article-id "作品ID" --content "沙发！" --dry-run
npx toutiao-ops comment reply --comment-id "内容片段" --content "感谢！"

# 查看粉丝画像
npx toutiao-ops analytics fans

# 获取热点
npx toutiao-ops inspiration --type hotspot
```

## 多账号管理

```bash
# 登录多个账号
npx toutiao-ops --account personal auth login
npx toutiao-ops --account work auth login

# 指定账号操作
npx toutiao-ops --account work publish article --title "..."

# 查看所有账号
npx toutiao-ops auth list
```

每个账号独立存储在 `~/.toutiao-ops/accounts/<name>/`，包含浏览器会话、二维码截图和账号元信息。

## 命令速查

| 命令 | 说明 |
|------|------|
| `auth check` | 检测登录状态 |
| `auth login` | 扫码登录 |
| `auth login --cookies <文件>` | 导入 Netscape 格式 Cookie 文件登录 |
| `auth logout` | 退出登录 |
| `auth backup` | 加密备份登录会话（login 成功后自动） |
| `auth restore` | 从加密备份恢复会话（check 未登录时自动尝试） |
| `auth forget` | shred 删除加密备份与密钥 |
| `auth list` | 列出所有账号 |
| `publish article` | 发布文章 |
| `publish video` | 发布视频 |
| `publish weitoutiao` | 发布微头条 |
| `content list` | 作品列表 |
| `comment list` | 评论列表 |
| `comment post` | 自己已发布作品下一级自评（--article-id/--url 二选一，--dry-run 先行，视频页已实测） |
| `comment reply` | 回复评论 |
| `comment like` | 点赞评论 |
| `comment delete` | 删除自己的一级评论（仅视频作品/纯文字，v0.3.7） |
| `analytics works` | 作品数据 |
| `analytics fans` | 粉丝画像 |
| `analytics income` | 收益数据 |
| `analytics content-detail` | 单个作品详情 |
| `collection list` | 列出合集（deprecated，发布流不调用；平台接口含真实集数，2026-12-13 登录态实测） |
| `collection create <name>` | 创建合集（deprecated；1-20 字，同名幂等；--description 简介、--cover 封面 1280x720，未实测） |
| `collection add <合集> <作品ID...>` | 作品加入合集（deprecated），逐个核验（未实测） |
| `inspiration` | 创作灵感 |

详细参数请查阅 `references/` 目录下对应模块文档。

## 环境要求

- Node.js >= 18
- macOS / Linux / Windows
- 首次登录需要显示器环境（扫码），后续可 `--headless` 运行

## License

MIT

## CLI v0.3.15 / SKILL v1.3.15（2026-12-30）

- 视频上传等待上限 40→150 分钟（`publish-video.js` waitForUpload，
  用户确认）：慢出口（约 400KB/s）下多 GB 整片（如 2.86GB/2:15:30）
  40 分钟内传不完会误超时，150 分钟覆盖；超时报错文案同步。
  npm test 158 全绿；2.86GB 原片实测约 28 分钟传完存草稿。

## CLI v0.3.14 / SKILL v1.3.14（2026-12-22）

- 作品声明规则变更（用户 2026-12-22）：默认不勾选任何选项，
  取代 v0.3.11 的只勾「AI生成」；平台预勾项一律点掉，
  显式 `--declaration` 仍支持（枚举/来源类互斥校验不变）。
  回执新增 `declarations_initial_checked`（点击前实勾列表，
  读不到记 null），默认回执 requested/applied/extra_checked 皆 []，
  `declarations_verified` 只认完整 DOM 复读核验。
  先写失败测试，npm test 150 → 158 全绿；登录态 live 核验待跑。

## CLI v0.3.13 / SKILL v1.3.13（2026-12-21）

- Gemini review CCMBInWfxms1 文档边角：README 同步至 v0.3.12 口径
  （目录树补 declarations.js/proxy-bridge.js/session-store.js/
  draft-verify.js，命令表合集三命令标 deprecated、补 comment delete
  与 auth backup/restore/forget）；SKILL 易乱码符号改纯文本。
  无代码逻辑变更，npm test 150 全绿。v0.3.9–v0.3.12 明细见 CHANGELOG.md
  （代理桥探测、声明只勾 AI生成+实勾核验、发布流去合集、文档同步）。

## CLI v0.3.8（2026-12-16）

- Gemini 复查收口：comment post/delete 响应监听窗口收紧（只捕获提交/删除点击窗口内的 POST，加载/刷新阶段不混入核验）；`comment post --article-id` 支持作品列表翻页查找老作品（`--max-pages` 默认 5、上限 20，回执 `own_search_pages`；翻页控件选择器未 live 验证）。支持范围收紧为仅支持视频作品、纯文字评论（不支持图片/表情包等富媒体）；图文/微头条作品暂不支持（非待实测，待用户决定再开），入口快速失败；commentId 提取仍未验证。npm test 108 → 121 全绿（先写失败测试）。

## CLI v0.3.7（2026-12-16）

- 新增 `comment delete` 删除自己的一级评论：`--url` 必填，`--comment-id`/`--content` 片段二选一，作者核对+唯一命中才删，确认弹窗后刷新复查标记消失才 `deleted=true`，`--dry-run` 只定位。
- 修复 `comment post` 核验误报（2026-12-16 真发测试评论实测：评论发表成功但回执 `comment_verified=false`）：DOM 核验改扫描评论区全部条目+去空白比较；接口拦截改读响应文本解析 JSON，回执带 POST 路径诊断。真发→删除闭环视频页实测通过；发评接口字段/commentId 提取与图文/微头条仍未验证。npm test 92 → 108 全绿（先写失败测试）。

## CLI v0.3.6（2026-12-15）

- 新增 `comment post` 一级自评/抢沙发（Gemini 分享建议，经仓库实况核对实施）：`--article-id`（经自己作品列表解析前台 URL 与状态，审核中/草稿/未通过/仅我可见快速失败）或 `--url` 二选一互斥，`--type` 兜底拼 URL，`--dry-run` 只定位评论框不提交；回执 `commentId` 拿不到显式 `null`、`comment_verified` 只认 API/DOM 核验、归属无法核验如实 `ownership_verified=false`。与 publish 不耦合（审核延迟）。content list 回执增量新增 `normalized_items`。npm test 62 → 91 全绿（先写失败测试）。
- 联调（2026-12-15 真实登录态 dry-run，未真实发表）：视频页选择器/试填/仅我可见拦截已实测；图文/微头条与发评接口字段未验证，首次先 `--dry-run`。详见 `CHANGELOG.md` 与 `references/comment-manage.md`。

## CLI v0.3.5（2026-12-15）

- 草稿回执契约规范化（draft-id-not-returned，5 条任务复现，用户批准晋升）：`draft_id` 恒为 `null`（平台不返回，永不编造、永不拿条目 ID 冒充），列表条目 ID 改名 `draft_item_id`；视频/图文/微头条回执字段 `draft_id/draft_item_id/draft_verified/draft_screenshot/draft_box_url/draft_verification` 恒齐全，`draft_verification` 证据字段恒齐全，下游 `publish_result` 可原样抄录。草稿路径 `draft_verified` 恒 boolean，非草稿路径 `null`；图文/微头条草稿未核验如实 `false`。旧字段全部保留，只新增 `draft_item_id`。npm test 55 → 62 全绿（先写失败契约测试）。
- 详见 `CHANGELOG.md`。

## CLI v0.3.4（2026-12-14）

- 存草稿核验：`publish video --draft` 存后进草稿箱 `profile_v4/manage/draft`，等列表加载完成（非 0 条占位、连续两次快照一致），按标题+时长（±2s，默认 ffprobe 读 `--file`，可 `--duration-s`）定位该条并整页截图；回执 `draft_verified`、`draft_screenshot`、`draft_verification`，能从条目链接/属性取到 ID 才返回 `draft_id`，否则如实 `null`。核验失败不影响草稿已保存，只如实报 false。
- 登录态持久化：`auth login` 成功后自动 AES-256 加密备份会话到 `/workspace/work/hws/.secrets/toutiao-session.enc`（0600，密钥 `toutiao.key` 0600 首次自动生成）；`auth check` 未登录先从备份恢复再检查（`--no-restore` 关闭）；新增 `auth backup|restore|forget`（forget 用 shred）。`.secrets` 不进 git/Drive/日志。
- 详见 `CHANGELOG.md`。

## CLI v0.3.3（2026-12-13）

- 视频发布多话题：`--topic` 可重复/逗号分隔、`--topics` 逗号列表；回执 `topics_requested/applied/skipped` 如实报告（applied 只认 DOM 证据）。
- 合集管理：`collection list|create|add` 子命令；发布 `--collection` 只选已有合集（选不到抛错），`--create-collection-if-missing` 尝试弹窗内新建；回执 `collection:{name,bound}`。
- 平台限制：`CanAddToAlbum=false`（2026-12-13 全量复查：原因为「仅我可见的视频不能被添加到合集」，与 reviewInfo.status=3 对应；较早同类视频多为 true，非取自站外永久禁止），加入合集会被剥离为 0 集，须以 `collection list` 核数为准；存草稿不返回 `draft_id`（回执 `null`）。
- 实测状态（2026-12-13 登录态）：`collection list` 已实测通过（走平台接口，返回真实集数）；仅 `collection create`/`add` 与发布弹窗内新建合集（`--create-collection-if-missing`）未经真实登录态实测，首次实跑后回填修正选择器。
