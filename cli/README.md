# @openclaw-cn/toutiao-ops

今日头条创作者平台全流程运营自动化 CLI 工具。

基于 Playwright 浏览器自动化，支持多账号管理，覆盖内容发布、评论互动、数据分析全链路。发布操作模拟真人行为，数据操作复用浏览器会话调用平台 API。

[![npm version](https://img.shields.io/npm/v/@openclaw-cn/toutiao-ops)](https://www.npmjs.com/package/@openclaw-cn/toutiao-ops)
[![license](https://img.shields.io/npm/l/@openclaw-cn/toutiao-ops)](./LICENSE)

## 功能一览

| 模块 | 功能 |
|------|------|
| **账号管理** | 多账号登录、QR 码扫码、会话持久化、账号切换 |
| **文章发布** | 标题/正文、封面（单图/三图/无）、首发、合集、作品声明 |
| **视频发布** | 视频上传、自定义/自动封面、话题、生成图文、可见性、合集 |
| **微头条发布** | 文本 + 多图、话题、首发、作品声明 |
| **作品管理** | 作品列表、按类型/状态筛选 |
| **评论管理** | 评论列表（含子评论）、一级自评、回复评论、点赞评论 |
| **数据分析** | 作品数据、粉丝画像（性别/年龄/地域/机型）、收益数据、单个作品详情 |
| **创作灵感** | 创作活动、热点推荐 |

## 安装

```bash
npm install @openclaw-cn/toutiao-ops
```

安装后会自动下载 Chromium 浏览器。如果自动下载失败，手动执行：

```bash
npx playwright install chromium
```

## 快速开始

```bash
# 1. 登录（首次需要手机扫码；已在浏览器登录时也可用 Cookie 文件登录）
npx toutiao-ops auth login
# 或导入浏览器导出的 Netscape 格式登录态（cookies.txt），无需扫码
npx toutiao-ops auth login --cookies cookies.txt

# 2. 发布一条微头条
npx toutiao-ops publish weitoutiao --content "Hello 头条！"

# 3. 查看粉丝数据
npx toutiao-ops analytics fans

# 4. 查看评论并回复
npx toutiao-ops comment list
npx toutiao-ops comment post --article-id "作品ID" --content "沙发！" --dry-run
npx toutiao-ops comment reply --comment-id "下一次更新" --content "预计下周发布！"
```

## 多账号

所有命令支持 `--account <name>` 全局参数，省略时使用 `default` 账号。每个账号的浏览器会话独立隔离。

```bash
# 登录工作号
npx toutiao-ops --account work auth login

# 用工作号发布文章
npx toutiao-ops --account work publish article --title "工作日报" --content "..."

# 查看所有已登录账号
npx toutiao-ops auth list
```

账号数据存储在 `~/.toutiao-ops/accounts/<name>/` 下。

## 命令参考

### 账号管理

```bash
toutiao-ops auth check                  # 检测登录状态
toutiao-ops auth login                  # 扫码登录
toutiao-ops auth login --cookies cookies.txt  # 导入 Netscape 格式 Cookie 文件登录（无需扫码）
toutiao-ops auth logout                 # 退出登录（清除缓存，不删加密备份）
toutiao-ops auth backup                 # 会话 AES-256 加密备份到 .secrets（login 成功后自动执行）
toutiao-ops auth restore                # 从加密备份恢复（auth check 未登录时自动尝试，--no-restore 关闭）
toutiao-ops auth forget                 # shred 删除加密备份与密钥
toutiao-ops auth list                   # 列出所有账号
```

### 内容发布

```bash
# 文章
toutiao-ops publish article \
  --title "标题" \
  --content "正文（\n分段）" \
  --cover "/path/cover.jpg" \
  --cover-mode single \
  --first-publish \
  --collection "专栏名" \
  --declaration "个人观点"

# 视频
toutiao-ops publish video \
  --file "/path/video.mp4" \
  --title "视频标题" \
  --cover "/path/cover.jpg" \
  --topic "话题名" --topic "话题二" \
  --topics "话题三,话题四" \
  --collection "合集名" \
  --description "简介" \
  --gen-article \
  --declaration "自行拍摄" \
  --visibility public

# 微头条
toutiao-ops publish weitoutiao \
  --content "微头条内容" \
  --images "img1.jpg,img2.jpg" \
  --topic "话题名" \
  --first-publish
```

### 作品与评论管理

```bash
toutiao-ops content list --type article         # 作品列表
toutiao-ops comment list --with-replies          # 评论列表（含子评论）
toutiao-ops comment post --article-id "作品ID" --content "沙发！" --dry-run  # 一级自评（或 --url 二选一）
toutiao-ops comment reply --comment-id "内容片段" --content "回复"
toutiao-ops comment like --comment-id "1"        # 点赞第一条评论
```

### 数据分析

```bash
toutiao-ops analytics works --type video         # 视频数据
toutiao-ops analytics fans                       # 粉丝画像
toutiao-ops analytics income --type article      # 图文收益
toutiao-ops analytics content-detail \
  --content-id "7623453165358170664" \
  --content-type 2                               # 单个作品详情
```

### 创作灵感

```bash
toutiao-ops inspiration                          # 创作活动
toutiao-ops inspiration --type hotspot           # 热点推荐
```

### 通用选项

| 选项 | 说明 |
|------|------|
| `--account <name>` | 指定操作账号（默认 `default`），置于子命令之前 |
| `--headless` | 无头模式运行（不弹出浏览器窗口） |
| `--draft` | 发布类命令：存为草稿而非发布 |

## 输出格式

所有命令以 JSON 格式输出到 stdout，便于程序化解析：

```json
{
  "success": true,
  "action": "published",
  "title": "文章标题"
}
```

错误输出到 stderr：

```json
{
  "error": "未登录，请执行 auth login",
  "stack": "..."
}
```

## 技术架构

```
┌─────────────────────────────────────────────┐
│              CLI (Commander.js)              │
├──────────────┬──────────────────────────────┤
│  发布模块     │       数据模块               │
│  (浏览器自动化) │  (浏览器内 fetch / API 拦截)  │
├──────────────┴──────────────────────────────┤
│     Playwright + Stealth Plugin              │
│     持久化浏览器上下文（per-account）          │
└─────────────────────────────────────────────┘
```

**发布操作**使用完整浏览器自动化：逐字输入、随机延迟、真实点击，模拟人类行为避免平台检测。

**数据操作**在浏览器内执行 `fetch()` 调用平台 API，复用已登录的 Cookie 和会话，获取结构化 JSON 数据。

### 反检测措施

- `playwright-extra` + `puppeteer-extra-plugin-stealth` 隐藏自动化特征
- 持久化浏览器上下文保留真实浏览器指纹
- 随机延迟 + 人类节奏模拟输入
- 主动关闭弹窗和权限请求

## 数据目录

```
~/.toutiao-ops/
└── accounts/
    ├── default/
    │   ├── browser-data/       # 浏览器会话数据
    │   ├── screenshots/        # 登录二维码截图
    │   └── meta.json           # 账号元信息
    └── work/
        └── ...
```

## 环境要求

- Node.js >= 18
- macOS / Linux / Windows
- 首次运行需要有显示器环境（扫码登录），后续可使用 `--headless`

## License

MIT

### 合集管理（CLI v0.3.3，list 已登录态实测，create/add 未实测）

```bash
toutiao-ops collection list                          # 列出合集（平台接口，含真实集数）
toutiao-ops collection create "合集名" --description "简介" --cover cover.jpg  # 1-20 字，同名幂等；封面推荐 1280x720
toutiao-ops collection add "合集名" <作品ID> [<作品ID>...]   # 逐个核验
# 发布时绑集：只选已有合集，选不到抛错；加 --create-collection-if-missing 尝试弹窗内新建
toutiao-ops publish video --file v.mp4 --title "标题" --collection "合集名"
```

- 视频多话题：`--topic` 可重复/逗号分隔，`--topics "A,B,C"` 列表形式；回执含 `topics_requested/applied/skipped`，applied 只认 DOM 证据，达平台上限即停。
- 回执 `collection:{name,bound}`：bound 只在核验选中后为 true。`CanAddToAlbum=false`（2026-12-13 全量复查：原因为「仅我可见的视频不能被添加到合集」，与 reviewInfo.status=3 对应；较早同类视频多为 true，非取自站外永久禁止），加入合集会被剥离为 0 集，须以 `collection list` 核数为准。
- 存草稿平台不返回 `draft_id`。v0.3.4 起 `--draft` 存后进草稿箱按标题+时长核验；v0.3.5 契约：`draft_id` 恒 `null`（永不编造），条目 ID 以 `draft_item_id` 呈现，回执草稿字段恒齐全（`draft_verified` 草稿路径恒 boolean、非草稿 `null`），`draft_verification` 证据字段恒齐全。

### 登录态持久化（CLI v0.3.4）

```
/workspace/work/hws/.secrets/        # 0700，可用 TOUTIAO_OPS_SECRETS_DIR 覆盖
├── toutiao-session.enc              # 0600，openssl aes-256-cbc -pbkdf2 -iter 200000 加密的 ~/.toutiao-ops（不含浏览器缓存）
└── toutiao.key                      # 0600，首次备份自动生成，与备份分开存放
```

`.secrets` 不进 git、不进 Drive，日志只打印路径与字节数。

### 一级自评 comment post（CLI v0.3.6，视频页 dry-run 已实测；v0.3.8 翻页+监听窗口）

```bash
toutiao-ops comment post --article-id "7718406538502750761" --content "沙发！" [--dry-run] [--headless]
toutiao-ops comment post --url "https://www.toutiao.com/article/7718406538502750761/" --content "沙发！"
# --article-id 列表未找到时兜底：--type article|video|weitoutiao
# 老作品不在首页时翻页查找：--max-pages <n>（默认 5、上限 20，翻页选择器未 live 验证）
```

- 只对已发布公开作品发评；审核中/草稿/未通过/仅我可见快速失败。与 publish 不耦合（审核延迟，公开后单独执行）。
- `--content` 必填非空、保守上限 500 字（平台上限未实测）。回执 `commentId` 拿不到显式 `null`，`comment_verified` 只认发评接口拦截或 DOM 回退核验，未核验 `success=false` 勿重复提交；dry-run 回执 `submitted=false`。
- 联调（2026-12-15 dry-run，未真实发表）：视频页已实测（评论按钮开抽屉、contenteditable 输入框、submit-btn disable 解除、仅我可见拦截）；发评接口字段未验证；仅支持视频作品、纯文字评论（不支持图片/表情包等富媒体）；图文/微头条作品暂不支持（非待实测，待用户决定再开），入口快速失败。风控时去掉 `--headless` 手动过验证（报错附截图路径）。

### 删除一级自评 comment delete（CLI v0.3.7，视频页已实测）

```bash
toutiao-ops comment delete --url "https://www.toutiao.com/video/7719421508191388189/" --content "唯一标记" [--dry-run] [--headless]
```

- `--comment-id` 与 `--content` 片段二选一；只删作者为自己且唯一命中的一条，删后刷新复查标记消失才 `deleted=true`。
