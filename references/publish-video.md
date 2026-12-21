# 视频发布

## 概述

通过浏览器自动化在 `https://mp.toutiao.com/profile_v4/xigua/upload-video` 完成视频上传和发布。上传视频后自动进入信息填写页面。

## 命令

```bash
toutiao-ops publish video --title "视频标题" --file "/path/to/video.mp4"
```

## 参数

| 参数 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `--file` | 是 | - | 视频文件本地路径（MP4、MOV 等） |
| `--title` | 是 | - | 视频标题（1～30 字符） |
| `--topic` | 否 | - | 话题名称（不含 `#`），**可重复传入，也可逗号分隔**：`--topic A --topic B` 或 `--topic "A,B"` |
| `--topics` | 否 | - | 话题列表，逗号分隔：`--topics "AI编程,软件工程,智能体"`，可与 `--topic` 混用（合并去重后逐个填写） |
| `--cover` | 否 | - | 自定义封面图片路径；不提供则自动选择推荐封面 |
| `--description` | 否 | - | 视频简介/描述 |
| `--gen-article` | 否 | false | 勾选「生成图文」获取额外图文创作收益 |
| `--declaration` | 否 | （无） | 作品声明，逗号分隔；**默认不勾选任何选项**（v0.3.14，2026-12-22 规则变更，平台预勾项一律点掉）；显式指定时来源类互斥（取自站外/引用站内/自行拍摄/AI生成 不可并存），可选项：`取自站外,引用站内,自行拍摄,AI生成,虚构演绎,投资观点,健康医疗`。去合集：`--collection` 已移除（传入报错），长片整片直传不切分 |
| `--visibility` | 否 | `public` | 谁可以看：`public`（所有人）/ `fans`（粉丝）/ `private`（仅自己） |
| `--draft` | 否 | false | 存为草稿而非直接发布（v0.3.4：存后进草稿箱按标题+时长核验并截图） |
| `--duration-s` | 否 | ffprobe 读 `--file` | 草稿核验用的视频时长（秒） |
| `--headless` | 否 | false | 无头模式运行 |

## 示例

```bash
# 基础发布
toutiao-ops publish video --title "我的视频" --file "/path/to/video.mp4"

# 完整参数（整片直传、声明默认不勾任何选项）
toutiao-ops publish video \
  --title "户外探险记录" \
  --file "/path/to/video.mov" \
  --cover "/path/to/cover.jpg" \
  --topics "户外运动,探险,露营" \
  --description "记录一次精彩的户外探险..." \
  --visibility public

# 存草稿
toutiao-ops publish video --title "草稿" --file "/path/to/video.mp4" --draft
```

## 自动化流程

1. 确认登录状态
2. 导航到视频上传页，关闭弹窗遮挡
3. 上传视频文件（通过隐藏 input 直接设置文件）
4. 等待上传和转码完成
5. 填写标题；话题逐个填写（精确 `#话题` 联想点击，无联想时 ArrowDown+Enter 回退，Escape 关闭下拉；达到页面提示的平台话题上限即停）
6. 处理封面：上传自定义封面或从推荐封面中选择（含多步确认对话框）
7. 填写简介、勾选生成图文（如指定）
8. 展开高级设置（如果折叠状态）
9. 设置作品声明（默认不勾任何选项：先读点击前 DOM 实勾状态记 `declarations_initial_checked`，未请求的已勾项全部点掉含平台预勾，复读核验；显式 `--declaration` 时已勾的请求项不点）、可见性（如指定）；不绑合集
10. 点击「发布」/「存草稿」按钮，并核验已离开上传页（防假成功）
11. 存草稿时（v0.3.4）：进入草稿箱 `https://mp.toutiao.com/profile_v4/manage/draft`，等列表加载完成（「共 N 条内容」N>0、条目已渲染、连续两次快照一致，而不是 0 条占位，最长 90 秒），按标题 + 时长（±2 秒）定位该条，整页截图

## 输出回执

```json
{
  "success": true,
  "action": "published",
  "title": "视频标题",
  "url": "https://mp.toutiao.com/...",
  "topics_requested": ["户外运动", "探险", "露营"],
  "topics_applied": ["户外运动", "探险"],
  "topics_skipped": [{ "topic": "露营", "reason": "not_confirmed_in_dom" }],
  "declarations_requested": [],
  "declarations_initial_checked": ["取自站外"],
  "declarations_applied": [],
  "declarations_extra_checked": [],
  "declarations_verified": true,
  "collection": { "name": null, "bound": false },
  "draft_id": null
}
```

- `topics_requested`：去重后实际尝试填写的话题；不合法的原始话题（过长/含特殊字符等）在填写前被拒绝并以 `topic_rejected` 记到 stderr，不进入 requested。
- `topics_applied`：**只认 DOM 证据**——下拉关闭后页面仍显示 `#话题` 才算填上。
- `topics_skipped`：未填上的话题及原因，如 `platform_cap_<n>`（达到平台上限）、`not_confirmed_in_dom`、`fill_failed: ...`。不得把 skipped 说成已添加。
- `declarations_initial_checked`：点击前 DOM 实勾列表（区分平台预勾与脚本点掉；上例即平台预勾「取自站外」、脚本点掉后复读全未勾）；点击前状态读不到记 `null`，区别于确无预勾的 `[]`。
- `declarations_applied/verified`：只认 DOM 实勾核验（复读完整、请求项全实勾且无额外实勾才 verified=true；默认不勾任何时须复读显示全部未勾，空/部分读数不算证据）；读不到状态如实 false，不假报。下游（en-video Stage 6）以此为门禁：verified 不是 true 不得继续发布流程，人工核对不勾任何声明选项并记录后才可继续。声明解析/互斥/点击规划逻辑以 `cli/src/declarations.js` 为准（默认 []、显式指定时来源类取自站外/引用站内/自行拍摄/AI生成 互斥、已勾的请求项不点/未请求的已勾项全部点掉）。
- `collection`：去合集后恒 `{name:null, bound:false}`，仅兼容旧回执消费者。
- `draft_id`：平台存草稿不返回草稿 ID（2026-12 实测）。v0.3.4 起草稿箱核验时若能从该条的链接参数（pgc_id/item_id/id…）或 data-*id 属性取到 ID 则返回，取不到如实 `null`，不要编造。`action` 为 `draft_saved` 只表示草稿已保存。
- 存草稿额外回执（v0.3.4）：`draft_verified`（标题与时长都在草稿箱匹配才为 true）、`draft_screenshot`（草稿箱截图路径）、`draft_box_url`、`draft_verification`（`title_match`、`duration_match`、`expected_duration`、`matched`、`same_title_count`、`list_count`、`reason`：matched / title_not_found / duration_mismatch_or_unknown / list_not_loaded / verify_error）。核验失败不代表草稿没存上，只表示未能独立确认。可直接作为 en-video-dub-toutiao `pipeline_state.py transition --to DRAFTED --draft-verified-by` 的输入。

## 注意事项

- 支持格式：MP4、MOV 等常见视频格式
- 大文件上传时间较长，请确保网络稳定
- 不提供封面时自动从「建议的封面」中选择第一个
- 高级设置区域可能为折叠状态，程序会自动展开
- 合集已退出发布流（deprecated）；CanAddToAlbum 等存量合集事项见 `references/collection-manage.md`。
- ✅ 多话题已登录态实测（2026-12-13）：平台上限恰为 10 个（页面提示「还可以添加N个话题」，填满后 N=0）；10 个话题逐个填写全部有官方联想、DOM chip 核验通过。注意话题 input 填入首个后 placeholder 变空且缩至 2px，须用 `input.arco-input-tag-input` 选择器 + focus（已修复）。
