# Ph11 — State / Result / Tool Contract Rework

> 状态：设计冻结草案（待实现）
>
> 目标：把 Bridge 的玩家状态、背包槽、实体、容器和每个工具自己的返回结果彻底分开，
> 同时降低上下文体积，补上探索/瞄准/掉落物相关能力。

## 1. 为什么需要这一阶段

当前返回存在四类问题：

1. `inventory.slots` 在 `state`、`result`、`observation` 中重复出现。
2. 容器工具会返回完整的 39 槽菜单、物品名称、组件预览，单次响应可达几十 KB。
3. 每个工具都返回同一套大快照，移动类工具也携带 `inventory.slots` 和 `entities`。
4. 缺少统一的开阔度、ASCII 地图、视线瞄准、掉落物工具和可查询的组件详情。

Ph11 的原则：

- **状态归状态**：`state` 只描述玩家当前数值状态。
- **结果归结果**：每个工具只返回它自己需要的结果。
- **槽位归槽位**：所有 `inventory.slots` 共用一种紧凑格式。
- **详情按需**：名称、耐久上限、组件等通过 `component_preview` 查询。
- **能数字就数字**：布尔值优先 `1/0`，减少 JSON 字符。

## 2. 文档索引

- [STATE-AND-SLOT.md](STATE-AND-SLOT.md) — `state`、`inventory.slots`、实体、开阔度、infoTxt 掉落行
- [CLI-FIRST.md](CLI-FIRST.md) — 当前迭代的 CLI-only 范围、可做项与 Bridge 依赖
- [TOOL-CONTRACTS.md](TOOL-CONTRACTS.md) — 每个工具的 `result` 精确契约
- [ALGORITHMS.md](ALGORITHMS.md) — 开阔度、ASCII 地图、scan_eye、look_at、walk_to、drop_item
- [LIVE-TEST.md](LIVE-TEST.md) — Round 2 真实游戏测试记录
- [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md) — 代码改动、迁移顺序、测试与验收

## 3. 已确认的决定

| 项 | 决定 |
|---|---|
| 开阔度采样 | 玩家中心周围边长 8 的立方体格点，候选少于 512；去重后作为分母 |
| 水 | 不算遮挡 |
| 岩浆 | 算遮挡 |
| 数字优先 | 布尔值用 `1/0`；能省略的字段就省略 |
| `~ ~ ~` | 遵循 Minecraft 命令坐标逻辑，相对执行位置 |
| `walk_to` 默认 `targetdistance` | `0.5` |
| `container_open` 槽位字段 | 只显示 `container_opened` |
| 容器标题 | 不保留 |
| 耐久 | 纯剩余耐久数字 |
| `component_preview` | 必须传 `index` |
| `craft` 多产物 | 使用 `items` 数组 |
| 掉落物提示 | `infoTxt` 增加一行 `index id count` 三元组 |

## 4. 不在本阶段内

- 不改变无 timeout、`query_job_status` 轮询的整体模型。
- 不改变寻路算法本身（Baritone 仍负责寻路）。
- 不新增图形 UI；仍以 JSON/ASCII 返回。
- 不把名称、组件、GUI 标题等塞回普通槽位。

## 5. 关键兼容性

Ph11 是**破坏性 schema 变更**：

- 旧工具 `delete_item`、`dump_junk`、`drop_junk` 删除，统一为 `drop_item`。
- `scan_surface` / `scan_connected` 保留名字，但共享新语义。
- 旧 `inventory.slots` 的元素结构会改变。
- 旧的 `container_open` 结果字段会改变。
- 所有提示词、工具目录、selfcheck、release 需要同步更新。

实现完成后，必须在 `main` / `tools` / `mcp` 三支同步，重新安装 tools 插件并完全重启 DSH。
