# CLI 工具使用规则

> 插件只暴露一个游戏入口：`cli`。参数是一条 Python 风格命令字符串，命令名沿用 tools 命名。
> `>>>` 只是交互提示符；工具调用写成 `cli {command:"..."}`，不要调用 `zff_client`、原生游戏工具或 MCP 游戏工具。

## 入口

```text
cli {command:"get_state"}
cli {command:"collect_item minecraft:oak_log radius=8"}
cli {command:"mine_block x=12 y=64 z=-3"}
cli {command:"path_to 12 64 -3 --timeout 30"}
cli {command:"path_to 12 64 -3 --force"}          # 明确忽略岩浆/深坑提醒
cli {command:"chat_turn message=hello"}
```

- `command` 必填；默认等 job 终态。返回结构：
  `{ok,tool,player,inventory,infoTxt,jobId?,state?,error?,message?,result?}`。
- 玩家没点「开始游戏」时，游戏命令返回 `not_started`；只有 `status`/`instances`/
  `serve`/`connect`/`disconnect`/`stop_client`/`tools`/`game`/`tasks` 等控制命令可用。
- 动作自身的 `result` 会保留（方块、物品、扫描、合成、job metrics）；只有自动环境快照被裁掉。
- 参数用 `key=value`、`--key value` 或 `--args '{"..."}'`。
- 移动工具最大 `timeoutSeconds=60`。
- 常用位置参数：`mine_block x y z`、`path_to x y z`、`walk_to x z`、`collect_item <item_id>`。
- 回地表/找地表：`cli {command:"surface-route"}` 默认只扫描并返回计划；确认后加 `--execute` 才移动。它复用内置事务脚本的算法（找开阔草地 → path_to → 必要时 force 重试）。

## `--force` 的挖掘语义

`mine_block` / `batch` / `dig_shaft` / `dig_tunnel` / `branch_mine` 支持 `--force`：

- 允许使用只剩 1 次耐久的镐子（否则 `tool_low`）。
- 允许用徒手/错误工具挖任何方块（否则 `wrong_tool`）。
- 用于你明确决定接受工具损耗/无掉落的场景；不要默认加。

## 返回字段

每个 `cli` 响应包含：

- `player`：health/food/air/坐标/维度/alive 等最小状态
- `inventory`：`usedSlots/freeSlots/full/fullness/items`（物品 id + count）
- `infoTxt`：Bridge 的紧急提示，最多 8 条
- `result`：动作/扫描/合成/方块的紧凑结果
- job 命令额外有 `jobId/state`；错误额外有 `error/message`
- `inventory_swap.fromSlot` 是背包槽 0..35（0..8 快捷栏，9..35 主背包），不是容器菜单槽；`hotbarSlot` 是 0..8。

只剥掉 `stateSnapshot`、自动 `scanSurface/reachability/entities`、`world`、`inventoryDetail`
这些**自动环境快照**；显式调用 `block_query`/`scan_*`/`inventory_slots`/`craft` 的结果仍会保留。

## 移动/拾取

- 3 秒没有显著位移，Bridge 会 `no_progress` 并停止；看到后停、探测、换路线，不要硬顶。
- 一次只提交一个移动目标，等 `done/failed/cancelled` 再提交下一个。
- `path_to` 默认允许 Baritone 破障（`allowBreak` 默认 true）；不想破坏地形时显式 `allowBreak=false`。
- `walk_to` 只处理短距离直线/台阶；被工作台等实体方块挡住时改用 `path_to`，不要原地跳。
- `--force` 只用于玩家明确要求/已确认安全的场景；默认不要用。

## 岩浆/深坑保护

所有移动命令（`path_to`、`path_open`、`walk`、`walk_to`、`tower`、`boat_sail` 等）在 Bridge 层检查目的地/下一格：

- 岩浆：返回 `lava_risk`，不创建/立即打断 job。
- 深坑（>4 格落差）：返回 `deep_drop_risk`。
- 玩家明确要求忽略时，命令加 `--force`；结果会带对应标记。

## 下矿/远征前置

下矿前看 `player`、`inventory.fullness` 和 `infoTxt`：

- 主镐耐久无法从 CLI 读取时，不接长挖矿；只做短任务，直到 `infoTxt` 或玩家确认安全。
- 食物看 `player.food/saturation`；背包看 `inventory.fullness`，接近 1 先回地面。
- 出现低耐久/低食物/背包满提示就立刻回地面，不原样重试。

## 失败与边界

- 先看 `error/code/message`，不要原参数连续重试。
- 破坏性动作先问玩家；玩家说停就停。
- 未知命令先 `cli {command:"tools"}`，不要猜。
- `wait` 是唯一允许阻塞的客户端调用，最长 30 秒。
- 插件只操作自己的游戏角色，不操作人类玩家客户端。
