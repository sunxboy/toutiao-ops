# 评论管理

## 概述

查看评论使用浏览器内 API 拦截获取结构化数据，回复和点赞使用浏览器自动化操作（避免直接 POST 被风控）。

`comment post`（CLI v0.3.6，2026-12-15 新增）在自己**已发布公开**作品下发一级评论（自评/抢沙发）：走前台作品页浏览器自动化，绝不伪造发评接口。它与 `publish` 三命令不耦合——发布后有审核延迟，自动自评会撞审核中/仅我可见，须等作品公开后单独执行。联调状态（2026-12-15 dry-run + 2026-12-16 真发测试评论→删除闭环）：**视频页已 live 验证**——评论按钮 `.video-action-button.comment` 点开 `.ttp-comment-wrapper` 抽屉，输入框 `div.comment-textarea[contenteditable=true]`（占位「说点什么吧...」），提交 `button.submit-btn`（未填时 class 含 `disable`；`insertText` 整段插入后按钮仍 disable，补真实按键才解除，CLI 已处理），列表 `ul.comment-list`；试填后清空验证通过。`--article-id` 对仅我可见作品（作品接口 `reviewInfo.status=3`，即使 `itemStatus=20`）快速失败实测通过。真发实测评论发表成功；旧核验误报已在 v0.3.7 修复（DOM 扫描全部条目+去空白、拦截文本解析）。`comment delete`（v0.3.7 新增）同日实测删净并刷新核验。发评接口字段仍未验证。支持范围（2026-12-16 用户定）：仅支持视频作品、纯文字评论（不支持图片/表情包等富媒体）；图文/微头条作品暂不支持（非待实测，待用户决定再开），入口快速失败。

评论管理页为左右分栏布局：左侧评论列表，点击后右侧展示评论详情、回复输入框和子评论列表。

## 命令

### 查看评论列表

```bash
toutiao-ops comment list [--with-replies]
```

### 发一级评论（自评/抢沙发，v0.3.6 新增，视频页已实测）

```bash
# 推荐：经自己作品列表解析前台 URL 与状态（审核中/草稿/未通过/仅我可见快速失败）
toutiao-ops comment post --article-id "7718406538502750761" --content "沙发！补充一点……"
# 或直接给前台 URL（二选一，互斥）
toutiao-ops comment post --url "https://www.toutiao.com/article/7718406538502750761/" --content "沙发！"
# 先 dry-run：只定位评论框+验证登录态/归属，不提交
toutiao-ops comment post --article-id "7718406538502750761" --content "沙发！" --dry-run --headless
```

### 删除自己的一级评论（v0.3.7 新增，视频页已实测）

```bash
toutiao-ops comment delete --url "https://www.toutiao.com/video/7719421508191388189/" --content "唯一标记" [--dry-run] [--headless]
# 或 --comment-id "<id>"（与 --content 二选一互斥）
```

只删作者为自己且唯一命中的一条（多条命中/作者不一致/作者未知拒绝，未删任何评论）；走评论区「删除」入口+确认弹窗（实测文案「确定删除此评论？」按钮「确认」）；回执 `deleted` 只在删除后刷新页面复查标记消失时 `true`，`commentId` 拿不到显式 `null`。删除端点实测 `/browser/2/comment/v1/delete_comment/`（仅监听页面自身请求，不伪造接口）。

### 回复评论

```bash
toutiao-ops comment reply --comment-id "评论ID或内容片段" --content "回复内容"
```

### 点赞评论

```bash
toutiao-ops comment like --comment-id "评论ID或内容片段"
```

## 参数

### comment list

| 参数 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `--article-id` | 否 | - | 指定文章 ID 的评论 |
| `--page` | 否 | `1` | 页码 |
| `--with-replies` | 否 | false | 同时获取每条评论的子评论/回复（会逐条点击有回复的评论从右侧面板提取） |
| `--headless` | 否 | false | 无头模式运行 |

### comment post

| 参数 | 必填 | 说明 |
|------|------|------|
| `--article-id` | 与 `--url` 二选一 | 自己作品 ID（推荐；经作品列表匹配 item_id/group_id 拿精确前台链接与状态。只查作品管理页当前加载列表，更早作品可能不在其中，此时加 `--type` 兜底或改用 `--url`） |
| `--url` | 与 `--article-id` 二选一 | 作品前台 URL，须 toutiao.com 域名；meta.json 有 userId 且详情页作者 ID 可提取时核验归属，不一致拒绝，无法核验回执 `ownership_verified=false` |
| `--content` | 是 | 评论内容，必填非空，保守上限 500 字（平台上限无确据、未实测） |
| `--type` | 否 | `article` / `video` / `weitoutiao`，仅 `--article-id` 列表未找到时兜底拼 URL（`/article/`、`/video/`、`/w/`） |
| `--dry-run` | 否 | 走到定位评论框+验证登录态/归属即停，不提交；回执 `dry_run=true`、`submitted=false` |
| `--headless` | 否 | 无头模式运行（风控/滑块时去掉，手动过验证） |

回执示例（已核验；`commentId` 拿不到时显式 `null`，永不编造）：

```json
{
  "success": true,
  "action": "comment_post",
  "articleId": "7718406538502750761",
  "url": "https://www.toutiao.com/video/7718406538502750761/",
  "type": "video",
  "commentId": null,
  "comment_verified": true,
  "verification": { "method": "dom", "reason": null },
  "ownership_verified": true,
  "dry_run": false,
  "submitted": true,
  "message": "一级评论已发表并核验通过"
}
```

核验双重：优先发评接口拦截（业务成功字段 + comment_id/id_str），DOM 回退（输入框清空且评论列表首条含刚发文本）。两者都无证据时 `comment_verified=false`、`success=false` 并提示勿重复提交以免重复评论，请到作品页人工确认。风控/滑块/未登录/定位失败时报错附截图路径（账号 screenshots 目录）。

### comment reply

| 参数 | 必填 | 说明 |
|------|------|------|
| `--comment-id` | 是 | 评论 ID（如 `7616903856538436387`）、评论内容片段（如 `讲的高科技`）、或序号（如 `1` 表示第一条） |
| `--content` | 是 | 回复内容（`\n` 换行） |
| `--headless` | 否 | 无头模式运行 |

### comment like

| 参数 | 必填 | 说明 |
|------|------|------|
| `--comment-id` | 是 | 评论 ID、内容片段、或序号（定位方式同 reply） |
| `--headless` | 否 | 无头模式运行 |

## 评论定位方式

`--comment-id` 支持三种定位方式（reply 和 like 通用）：

1. **精确 ID**：传入评论的 `id_str`，如 `7616903856538436387`
2. **内容片段**：传入评论内容中的关键字，如 `讲的高科技`（匹配第一条包含该文本的评论）
3. **序号**：传入数字 `1`~`10`，表示列表中的第 N 条评论

## 数据获取策略

- **评论列表**：拦截页面 API（含完整评论数据） → 回退 DOM 提取
- **子评论**：点击评论后从右侧面板的 `.sub-comment-item` 提取
- **回复/点赞**：浏览器自动化操作

## 输出示例

### comment list

```json
{
  "success": true,
  "source": "api_intercept",
  "comments": [
    {
      "id": "7616903856538436387",
      "author": "好学Chatgpt",
      "authorId": "67250406740",
      "isFan": true,
      "content": "下一次更新预计什么时候发布？",
      "time": "03-14 08:37",
      "diggCount": 0,
      "replyCount": 1,
      "location": "辽宁",
      "articleTitle": "OpenClaw-CN v0.1.7 重磅更新！...",
      "articleType": "微头条",
      "replies": [
        { "author": "我", "content": "预计下周发布", "time": "03-14 09:27" }
      ]
    }
  ],
  "count": 10
}
```

### comment reply

```json
{
  "success": true,
  "action": "replied",
  "commentId": "讲的高科技一些",
  "replyContent": "哈哈，你这个比喻很形象！",
  "message": "回复成功"
}
```

### comment like

```json
{
  "success": true,
  "action": "liked",
  "commentId": "讲的高科技一些",
  "before": "赞",
  "after": "1",
  "message": "点赞成功"
}
```

## 注意事项

- 点赞为切换操作：已赞状态下再次点赞会取消赞
- `--with-replies` 会增加耗时，因为需要逐条点击有回复的评论
- 子评论数据需要点击评论后才会加载，API 中不包含子评论详情
- `comment post` 只对已发布公开作品有效；审核中/草稿/未通过/仅我可见会被拦截（`--article-id` 路径）。视频页选择器已实测（见上）；仅支持视频作品、纯文字评论（不支持图片/表情包等富媒体）；图文/微头条作品暂不支持（非待实测，待用户决定再开），入口快速失败。发评接口字段/commentId 未实测，视频页下次真发借 `post_paths_seen`/`api_response_fields` 补齐。作品列表默认翻页查找（`--max-pages` 默认 5、上限 20，v0.3.8；走页面分页控件，翻页选择器未 live 验证），仍找不到改用 `--url`；响应监听只捕获提交/删除点击窗口内的 POST（v0.3.8），加载/刷新阶段不混入核验
