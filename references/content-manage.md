# 作品管理

## 概述

通过浏览器内 API 拦截从 `https://mp.toutiao.com/profile_v4/manage/content/all` 获取作品列表数据。

## 命令

```bash
toutiao-ops content list [--type all] [--status published] [--page 1] [--limit 20]
```

## 参数

| 参数 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `--type` | 否 | `all` | 筛选类型：`article` / `video` / `weitoutiao` / `all` |
| `--status` | 否 | `published` | 状态：`published` / `reviewing` / `rejected` |
| `--page` | 否 | `1` | 页码 |
| `--limit` | 否 | `20` | 每页数量 |
| `--headless` | 否 | false | 无头模式运行 |

## 数据获取策略

1. 优先拦截页面加载时发出的 API 请求，获取结构化 JSON
2. 回退方案：从页面 DOM 提取作品列表

## 输出示例

```json
{
  "success": true,
  "source": "api_intercept",
  "items": [...],
  "count": 20
}
```

每个 item 包含：标题、发布时间、阅读量、评论数、审核状态等字段。

## 老作品翻页查找（CLI v0.3.8）

`comment post --article-id` 经 `searchOwnContent` 在自己作品列表中跨页查找（首页为 mp_provider 首屏约 10 条）：默认最多翻 5 页，`--max-pages <n>` 可调（上限 20），找到即停，空页/重复页/无下一页终止；回执 `own_search_pages` 报告实际翻页数，未找到时报错含终止原因并建议加大上限或改用 `--url`。mp_provider 接口分页参数无实测确据，翻页走页面自身分页控件触发请求再拦截（多选择器+「下一页」文本回退），翻页选择器未经 live 验证（2026-12-16 无登录态），首次使用老作品 ID 时留意回执页数与结果。
