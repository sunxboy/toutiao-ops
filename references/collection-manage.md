# 合集管理

> ⚠️ **Deprecated（2026-12-20 发布流程定稿）**：长片整片直传头条、不分集不建合集，发布流不再调用 collection create/list/add，`publish video --collection` 已移除。本页命令保留仅供历史合集维护。

## 概述

独立合集管理命令：列出合集、创建合集、把已发布作品加入合集。发布视频时选合集（`publish video --collection`）见 `references/publish-video.md`。

> 实测状态（2026-12-13 真实登录态）：`collection list` 已实测通过，走平台接口返回真实集数；`create`/`add` 仍未实测（入口已修正为作品管理「合集」页签的视频合集页，按钮选择器防御式编写，找不到时抛带页面文本片段的明确错误，绝不假报成功）。

## 命令

```bash
# 列出合集（平台接口，含真实集数）
toutiao-ops collection list

# 创建合集（1-20 字；同名已存在则幂等返回，不重复创建）
toutiao-ops collection create "软件开发的未来" --description "圆桌讨论系列" --cover "/path/to/cover.jpg"

# 把已发布作品加入合集（可多个作品 ID，逐个核验）
toutiao-ops collection add "软件开发的未来" 7718406538502750761 7718410237392339465
```

## 参数

### collection list

| 参数 | 必填 | 说明 |
|------|------|------|
| `--headless` | 否 | 无头模式运行 |

输出：`{ success, action: "collection_list", collections: [{name, id, kind, item_count, status_code}], count, source: "api_live_verified_2026-12-13", note }`。视频合集走 `GetAlbumInfoByMediaId` 接口、文章合集走 `fe_api/collection/list`，`item_count` 为平台 AlbumItemNum 实数（2026-12-13 实测：「软件开发的未来：圆桌讨论」id=7718419831187309092，item_count=0，status_code=40，页面显示仅我可见）。

### collection create \<name\>

| 参数 | 必填 | 说明 |
|------|------|------|
| `<name>` | 是 | 合集名称，1–20 字（精确匹配判重，不做模糊匹配） |
| `--description` | 否 | 合集简介（≤100 字，超长截断） |
| `--cover` | 否 | 合集封面图片路径：jpg/jpeg/png/webp，推荐 **1280x720**；文件不存在或扩展名不合法在打开浏览器前就报错。弹窗内上传选择器未实测，找不到上传 input 明确抛错（合集不创建） |
| `--headless` | 否 | 无头模式运行 |

输出：`{ success, action: "collection_create", collection: { name, created, exists, cover, cover_applied, cover_note } }`

- `created=false, exists=true`：同名合集已存在，幂等返回；此时即使给了 `--cover` 也不更新封面，`cover_applied=false` 并在 `cover_note` 说明。
- `cover_applied=true` 只表示封面文件已提交到上传 input（选择器未实测），以页面实际显示为准，不要据此假报封面已生效。
- 创建后会在列表文本中核验合集名出现，核验不到抛错，不假报成功。

### collection add \<collection\> \<item-ids...\>

| 参数 | 必填 | 说明 |
|------|------|------|
| `<collection>` | 是 | 合集名称（须已存在，否则报错提示先 create） |
| `<item-ids...>` | 是 | 已发布作品 ID，可多个 |
| `--headless` | 否 | 无头模式运行 |

输出：`{ success, action: "collection_add", collection: { name, bound }, added: [...], failed: [{item_id, reason}], note }`

- `added` 只含 DOM 核验通过的作品（合集页文本中能看到该作品 ID）；其余进 `failed` 并带原因。
- `bound` 只在至少一件核验加入后为 `true`。

## 平台限制（重要，2026-12-12 实测）

- `CanAddToAlbum=false` 的视频**不具备合集资格**：创建合集成功、发布时选中合集、add 操作看似完成，平台仍会把集数剥离为 0（AlbumItemNum=0）。2026-12-13 全量复查 69 条作品：false 的接口原因统一为「仅我可见的视频不能被添加到合集」，与 reviewInfo.status=3 一一对应（ItemStatus 均为 20）；同为取自站外配音的较早视频多为 true，故不是取自站外永久禁止，而是视频处于仅我可见状态时不可入集。Dec 9 的 TopTeqs、Dec 12 圆桌三集截至 12-13 仍为 false，延时补绑须等其状态转为可入集后再试。
- 因此任何「已入集」结论都必须以事后核数为准：`collection list`（及平台侧 AlbumItemNum）确认集数 >0 才能报 bound/已入集；核验不到就如实报告未入集及可能原因（取自站外资格限制），**不得假报 bound**。
- 发布回执 `collection:{name,bound}` 的 bound 只代表发布页核验选中，同样不保证入集。

## 其他注意事项

- 存草稿平台不返回 `draft_id`（回执恒为 `null`）；草稿阶段绑合集同样受上述资格限制约束。
- 合集名精确匹配：名字相近的合集不会被误选，选不到就报错。
- 入口实测（2026-12-13）：首页左栏无「合集管理」；合集在作品管理页签内，文章合集 `/profile_v4/graphic/collections`、视频合集 `/profile_v4/xigua/content-manage-collections?action=pSeriesManage`（含编辑合集/设为公开）。create/add 首次实跑仍需确认新建弹窗字段与添加作品流程，并回填选择器。
