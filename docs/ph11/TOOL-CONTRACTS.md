# Ph11 — 工具 result 契约

## 1. 公共包

所有游戏工具响应：

```json
{
  "ok": 1,
  "tool": "mine_block",
  "state": [ ... ],
  "dimension": "minecraft:overworld",
  "inventory": { ... },
  "result": { ... },
  "jobId": "j-...",
  "jobState": "queued"
}
```

- `ok` 用 `1/0`；失败时附 `error` / `message`。
- `state` / `inventory` 见 [STATE-AND-SLOT.md](STATE-AND-SLOT.md)。
- `result` 只保留本文件定义的内容。
- 异步动作只返回 `jobId` 和 `state`，不等待；LLM 轮询 `query_job_status jobId=...`。
- 不设 timeout；不提供 `--timeout` / `timeoutSeconds`。

## 2. 工具总表

| 工具 | result | 备注 |
|---|---|---|
| `get_state` | 无独立 result | 顶层只有一份 `inventory` |
| `craft` | `{success, items|item}` | 只报成功和产物槽位 |
| `place_block` | `{success}` | 不返回物品/背包/实体 |
| `container_move` | `{success}` | 不返回 before/after/slots |
| `container_open` / `container_read` | `{slotCount, carried, container_opened, truncated}` | 只显示容器槽 |
| `inventory_slots` | `{playerInventory}` | 只显示玩家背包槽 |
| `component_preview` | 完整物品详情 | 必须带 `index` |
| `path_to` / `walk_to` / `walk` | `{success, state, distanceLeft?}` | 不返回 inventory/entities |
| `batch` | `{success, items:[{tool,success,state}]}` | 不返回 inventory/entities |
| `query_layer` | `{y, origin, legend, map}` | ASCII 层图 |
| `scan_eye` | `{y, origin, legend, map}` | 8×8 视线图 |
| `scan_surface` / `scan_connected` | `{types}` 或 `{positions, pitHazards}` | 两名字同语义 |
| `drop_item` | `{outcome, position?}` | 异步，约 1s 后结果 |
| `look_at` | `{success}` | 只改朝向 |
| `ore_log` | 读后清空 | 不重复返回旧矿 |

## 3. `craft`

```json
"result": {
  "success": 1,
  "items": [
    { "index": 12, "id": "minecraft:stone_pickaxe", "count": 1 }
  ]
}
```

- 单产物也允许 `item`；多产物必须 `items`。
- `index` 是合成后产物在玩家背包中的槽位。
- 不返回配方、材料、工作台、job metrics。
- 失败：

```json
"result": { "success": 0, "error": "missing_materials" }
```

## 4. `place_block`

```json
"result": { "success": 1 }
```

失败可带 `error`，不返回方块 ID、位置、背包。

## 5. `container_move`

```json
"result": { "success": 1 }
```

- 不再返回 `moved/verified/changed/before/immediate/after/slots`。
- 是否成功只看 `success`。
- 需要查看移动后的容器内容，另调用 `container_read`。

## 6. `container_open` / `container_read`

```json
"result": {
  "slotCount": 39,
  "carried": { "id": "minecraft:air", "count": 0 },
  "container_opened": [
    { "index": 0, "id": "minecraft:raw_iron", "count": 6 },
    { "index": 2, "id": "minecraft:iron_ingot", "count": 1 }
  ],
  "truncated": 0
}
```

- 不返回 `menuClass`、`containerId`、`title`、`slots`。
- `container_opened` 只含容器槽；玩家背包槽用 `get_state` / `inventory_slots`。
- `index` 是容器菜单索引。
- `carried` 是光标物品，只有 `{id,count}`。
- `truncated = 1` 时只返回截断后的数组。

## 7. `inventory_slots`

```json
"result": {
  "playerInventory": [
    { "index": 0, "id": "minecraft:stone_pickaxe", "count": 1, "durability": 1 },
    { "index": 2, "id": "minecraft:cobblestone", "count": 64 }
  ]
}
```

- 只含玩家背包槽，不含容器。
- 普通槽位三元组；耐久物品追加纯数字 `durability`。

## 8. `component_preview`

调用：

```text
component_preview { index: 11 }
```

可选参数 `scope`：

- `player`：玩家背包；
- `container`：当前打开的容器。

默认：有容器打开时用 `container`，否则用 `player`。若同一 index 同时存在，显式传 `scope`。

返回：

```json
{
  "index": 11,
  "scope": "player",
  "id": "minecraft:stone_pickaxe",
  "count": 1,
  "name": "Pioche en pierre",
  "maxStackSize": 1,
  "damage": 130,
  "maxDamage": 131,
  "durability": 1,
  "hasComponents": 1,
  "componentPreview": "{minecraft:damage=>130}"
}
```

- 普通槽位不再返回这些字段。
- `container_preview` 作为别名，行为相同。
- `index` 必填；缺失返回 `missing_index`。

## 9. 移动类工具

适用于：

- `path_to`
- `walk_to`
- `walk`
- `batch`

`result` 只允许：

```json
{
  "success": 1,
  "state": "done",
  "distanceLeft": 0.7
}
```

- 不返回 `inventory.slots`。
- 不返回 `observation.entities`。
- 不返回方块扫描、路径节点、掉落物列表。
- `batch` 的子项只保留 `{tool, success, state}`。

### 9.1 `walk_to` 到达语义

新增参数：

```text
targetdistance
```

默认 `0.5`。

停止条件：

```text
sqrt((x-targetX)^2 + (z-targetZ)^2) < targetdistance
且 abs(y-targetY) < 2
```

3 秒内位移不足阈值时：

- 中断；
- 返回 `success: 0`、`error: "no_progress"`、最后距离/位置。

## 10. `query_layer`

```json
{
  "ok": 1,
  "y": -40,
  "origin": [-89, -29],
  "legend": "D=deepslate T=tuff I=iron . =air L=lava W=water S=sculk P=sculk_vein",
  "map": [
    "DDDDDD.......DD",
    "DDDDDT.......DD",
    "DDDDDTI......DD"
  ]
}
```

- 一个字符一个方块；空气固定 `.`。
- 其他符号以字母开头；冲突用 `D1`、`D2`。
- `origin` 是地图左上角的世界 `x,z`。
- 不返回 `pitHazards`；需要危险液体时用 `scan_surface/connected`。

## 11. `scan_eye`

```json
{
  "ok": 1,
  "y": -40,
  "origin": [-89, -29],
  "legend": "D=deepslate T=tuff I=iron . =air L=lava W=water",
  "map": [
    "D[11]I[12]...",
    "..."
  ]
}
```

- 玩家先看向目标位置。
- 以视线中心 8×8 点阵发射 64 条射线。
- 每条射线最长 30 格。
- 单元格为 `symbol[distance]`；距离为整数欧氏距离。
- 射线未命中时用 `.`。
- `map` 固定 8 行。

## 12. `scan_surface` / `scan_connected`

两个名字保留为别名，共用实现。

### 不传参数

```json
"result": {
  "types": ["minecraft:deepslate", "minecraft:tuff", "minecraft:iron_ore"]
}
```

只返回方块种类，不返回每个坐标。

### 传 `block` / `blockId`

```json
"result": {
  "block": "minecraft:iron_ore",
  "positions": [[-60, -62, -60], [-59, -62, -60]],
  "pitHazards": {
    "lava": [[-60, -62, -60]],
    "water": [[-96, 53, -2]]
  }
}
```

- 坐标必须是数字数组，不用字符串。
- 不返回 `pits`。
- `pitHazards` 只包含检测到的水/岩浆位置。

## 13. `ore_log`

- 返回当前发现的矿物列表。
- 返回一次后立即清空。
- 清空失败时返回 `error`，不静默保留。

## 14. `drop_item`

删除：

- `delete_item`
- `dump_junk`
- `drop_junk`

新增：

```text
drop_item { relative: "~ ~ ~" }
```

- 坐标遵循 Minecraft 命令逻辑：
  - `~` / `~n` 相对玩家执行位置；
  - 绝对数字按世界坐标；
  - 不是视线方向。
- 工具异步执行，约 1 秒后返回：

```json
"result": {
  "outcome": "dropped",
  "position": [12.5, 64, -3.2]
}
```

或：

```json
"result": { "outcome": "cleared" }
```

- 需要测试实际落点后调整相对偏移。

## 15. `look_at`

```text
look_at { x, y, z }
```

- 只改变玩家朝向。
- 返回 `{success:1}`。
- 挖方块、放方块、交互、攻击实体前自动调用。
- 非寻路直线移动前自动调用。
- 寻路交给算法，不强行覆盖 Baritone 的朝向。

## 16. `infoTxt` 掉落物提示

拾取掉落物时追加一行：

```text
12 minecraft:coal 3
```

对应：

```json
"infoTxt": ["12 minecraft:coal 3"]
```

- `index` 为拾取后的背包槽。
- 一行一个三元组；不附加物品名。

## 17. 删除/别名清单

| 旧 | 新 |
|---|---|
| `delete_item` | 删除，`drop_item` |
| `dump_junk` | 删除，`drop_item` |
| `drop_junk` | 删除，`drop_item` |
| `scan_surface` | 保留别名，新语义 |
| `scan_connected` | 保留别名，新语义 |
| `container_preview` | `component_preview` 别名 |

## 18. 工具目录影响

预计原语数量变化：

```text
-3  delete_item/dump_junk/drop_junk
+1  drop_item
+1  look_at
+1  component_preview
+1  scan_eye
```

净变化：`132 - 3 = 129` 个 catalog 原语；`component_preview`/`look_at`/`drop_item`/`scan_eye` 目前走 CLI 特殊命令或 Bridge 直接 RPC，未计入 catalog。

`scan_surface` / `scan_connected` 保留两个别名，不减少条目。

实现时必须同步：

- `catalog.json`
- `tools.mjs`
- `selfcheck.mjs`
- `TOOL-CATALOG.md`
- `run-all` / 工具数量断言
- release manifest
