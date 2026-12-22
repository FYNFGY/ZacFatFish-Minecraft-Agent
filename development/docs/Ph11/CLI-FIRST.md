# Ph11 — CLI 优先实施范围

> 当前迭代只做 CLI / 插件结果层。**不修改 Java Bridge、不重建 mod jar、不安装新 jar。**
>
> 完整目标见 [README.md](README.md)，需要 Bridge 才能提供的数据单独列为后续阶段。

## 1. 当前阶段边界

### 本轮做

- `cli` 入口的 state/result 整形。
- 现有原语输出到 CLI 时的契约统一。
- 能从现有原始数据直接派生的新命令/别名。
- CLI parser、参数、帮助、提示词、测试。
- 三个分支同步、tools 插件安装、DSH 重启。

### 本轮不做

- `GameState.java` / `Tools.java` / `Containers.java` 的算法改造。
- `openness` 的 512 射线计算。
- `scan_eye` 射线扫描。
- 新 `look_at` 原语。
- `walk_to` 的原生到达判定/3 秒中断。
- `drop_item` 的新异步 Job。
- 新的 mod jar / bridge 版本。

## 2. 能从现有数据直接做的

| 项目 | CLI 侧做法 | 需要 Bridge？ |
|---|---|---|
| `state` 数字二元组 | 从现有 `get_state.player` 转 `[["health",20], ...]` | 否 |
| 唯一 `inventory` | 删除 `result/observation` 中的重复副本 | 否 |
| `inventory.slots` 三元组 | 从原始 `item{id,count,damage,maxDamage}` 转换 | 否 |
| 耐久 | `maxDamage - damage` 纯数字 | 否 |
| `observation.entities` 三元组 | 取 `id/life/position` | 否 |
| `container_open/read` | 从原始 `slots` 生成 `container_opened` | 否 |
| `container_move` | 只保留 success/失败 | 否 |
| `craft` | 从结果/背包变化取产物 index | 否（若原始数据足够） |
| `place_block` | 只保留 success | 否 |
| `path_to/walk_to/batch/walk` | result 白名单，删除 inventory/entities | 否 |
| `component_preview` | 用现有槽位里的 `componentPreview` 组成新命令 | 否 |
| `inventory_slots` | 统一为 `playerInventory` | 否 |
| `query_layer` ASCII | 把现有层数据转 ASCII | 可能需要补少量原始输出 |
| `scan_surface/connected` 合并 | CLI 层统一两个命令的输出 | 可能需要补少量原始输出 |
| `infoTxt` 掉落行 | 解析现有拾取事件/结果 | 可能需要事件字段 |
| `drop_item` | Bridge `DropItemJob`，CLI 支持 `~` 坐标 | 否（已实现） |
| `look_at` | Bridge `Actions.lookAt` + CLI 特殊命令 | 否（已实现） |
| `openness` | Bridge 8×8×8 射线 | 否（已实现） |
| `scan_eye` | Bridge 8×8 ASCII 射线 | 否（已实现） |
| `walk_to targetdistance` | 只加 CLI 参数，原生到达判定仍未实现 | 是（完整语义） |

## 3. CLI 侧实现顺序

### C1 — 统一投影函数

新增/调整：

```text
src/plugin/zff-mc/src/plugin/cli-view.mjs
```

- `statePairs(player)`：玩家状态转二元组。
- `slotTriple(slot)`：统一槽位三元组。
- `inventoryView(inv)`：唯一背包摘要 + slots。
- `entityTriple(entity)`：实体三元组。
- `shapeResult(tool, raw)`：按工具白名单裁剪。
- 禁止字段守卫：`name/maxStack/componentPreview/containerSlot/playerInventory` 不得出现在普通槽位。

### C2 — 工具结果白名单

在 `cli-view.mjs` / `main.mjs` 实现：

```text
craft
place_block
container_open
container_read
container_move
inventory_slots
path_to
walk_to
batch
walk
get_state
```

输出按 [TOOL-CONTRACTS.md](TOOL-CONTRACTS.md) 执行。

### C3 — 能在 CLI 层新增的命令

优先做不依赖新 Bridge 原语的：

```text
component_preview { index }
container_preview { index }     # 别名
inventory_slots                # 已有
query_layer                    # 先整形现有数据
scan_surface / scan_connected  # 先合并 CLI 输出
```

暂不做：

```text
openness
scan_eye
look_at（新原语）
drop_item（完整相对坐标/异步）
walk_to targetdistance（原生）
```

### C4 — CLI parser / 提示词 / 测试

- `component_preview` 的 `index` 参数。
- `walk_to --targetdistance` 先接收并写入 args，但在 Bridge 支持前明确返回 `unsupported`，不能假装已生效。
- 更新 `defaults/tools.md`、`defaults/rules.md`、`skills/zff-client/references/*`。
- 更新 contract tests，不改 Java 测试。

## 4. 必须显式标注的“暂不支持”

对于依赖 Bridge 的新能力，CLI 不能静默忽略参数：

| 命令 | 当前行为 |
|---|---|
| `walk_to --targetdistance` | 解析参数，但返回 `unsupported: bridge_walk_targetdistance`，直到 Bridge 实现 |
| `drop_item` | 暂映射旧原语；完整相对坐标语义返回 `unsupported` |
| `look_at` | 工具不存在；不注册 |
| `openness` | state 中不出现该字段 |
| `scan_eye` | 工具不存在；不注册 |
| `scan_surface/connected` 新语义 | 先整形旧输出；缺少的 `types/pitHazards` 标记 `partial` |

这样 AI 不会误以为新能力已经可用。

## 5. 验收

```powershell
node test\run-all.mjs
node src\plugin\zff-mc\selfcheck.mjs
node ..\zff-tools\src\plugin\zff-mc\selfcheck.mjs
```

- 不改 Java 文件。
- 不重建 Bridge jar。
- tools/mcp 同步 CLI 代码。
- tools 插件安装后重启 DSH。
- 先验证：

```text
cli {command:"get_state"}
cli {command:"inventory_slots"}
cli {command:"container_open ..."}
cli {command:"component_preview index=11"}
```

## 6. 转入 Bridge 阶段的条件

以下任意一项开始实现时，才进入 Bridge/MOD 阶段：

- 需要真实 `openness`；
- 需要 `scan_eye`；
- 需要 `look_at` 原语；
- 需要 `walk_to` 原生停止判定；
- 需要 `drop_item` 真实异步落点；
- 需要 `scan_surface/connected` 的原始 types/pitHazards；
- 需要拾取 `infoTxt` 的服务端事件。

在此之前，Ph11 只在 CLI 层推进。

## 7. 当前进度（Round 1）

已完成：

- `state` 数字二元组（`openness` 仅在有原始字段时出现）
- 唯一 `inventory`
- `inventory.slots` 三元组 + 纯数字 durability
- `observation.entities` 三元组
- `get_state` 单份 inventory
- `craft` / `place_block` / `container_move` / `container_open` / `container_read` / `inventory_slots` / 移动类 result 投影
- `component_preview` / `container_preview` CLI 命令
- `jobState` 替代与 `state` 冲突的旧 `state` job 字段
- 39/39 suites、tools 170/170、mcp 165/165

尚未实现（等 Bridge 或后续轮次）：

- 真实 `openness`
- `scan_eye`
- 新 `look_at` 原语
- `drop_item` 完整语义
- `walk_to targetdistance` 原生判定
- `scan_surface/connected` 的完整新语义
- 服务端拾取 `infoTxt` 事件

## 8. Bridge 进度（Round 0-1）

- `openness` 已由 Bridge 的 8×8×8 射线提供（水不挡/岩浆挡）。
- `look_at` 已加入 Bridge，并同步到 CLI 特殊命令；只改朝向，不移动玩家。
- `walk_to targetdistance` 已加入 Bridge 到达判定（默认 0.5，|dy|<2）。
- `ore_log` 已改为消费一次后清空。
- Bridge jar 已构建、安装并做过矿洞 openness 实测。
- `scan_eye` 已加入 Bridge（8×8 射线，`symbol[distance]` ASCII），CLI 特殊命令可调用。
- `query_layer` 已在 CLI 侧输出 ASCII `legend/map`，不再回传 15×15 ids 数组。

