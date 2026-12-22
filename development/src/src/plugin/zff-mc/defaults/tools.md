# CLI 工具使用规则

> 插件只暴露一个游戏入口：`cli`。参数是一条 Python 风格命令字符串，命令名沿用 tools 命名。
> `>>>` 只是交互提示符；工具调用写成 `cli {command:"..."}`，不要调用 `zff_client`、原生游戏工具或 MCP 游戏工具。

## 入口

```text
cli {command:"get_state"}
cli {command:"collect_item minecraft:oak_log radius=8"}
cli {command:"mine_block x=12 y=64 z=-3"}
cli {command:"path_to 12 64 -3"}                     # 立即返回 jobId，随后轮询
cli {command:"path_to 12 64 -3 --force"}          # 明确忽略岩浆/深坑提醒
cli {command:"chat_turn message=hello"}
```

- `command` 必填；游戏工具**立即返回**，不等待、不设 timeout：
  `{ok,tool,state,dimension,inventory,result?,jobId?,jobState?,error?,message?}`。
- 有 `jobId` 时，LLM 用 `cli {command:"query_job_status jobId=<id>"}` 轮询，直到 `jobState` 为 `done`/`failed`/`cancelled`；不要原地等。
- 玩家没点「开始游戏」时，游戏命令返回 `not_started`；只有 `status`/`instances`/
  `serve`/`connect`/`disconnect`/`stop_client`/`tools`/`game`/`tasks` 等控制命令可用。
- 每个工具保留自己的紧凑 `result`（方块/物品/扫描/合成等，限制大小）；自动环境快照和信息提示仍被剥掉。成功看 `ok`，失败看 `error`/`message`。
- 参数用 `key=value`、`--key value` 或 `--args '{"..."}'`。
- 不提供 `--timeout`/`timeoutSeconds`；长任务靠轮询 `query_job_status`。
- 常用位置参数：`mine_block x y z`、`path_to x y z`、`walk_to x z`、`collect_item <item_id>`。
- 回地表/找地表：`cli {command:"surface-route"}` 默认只扫描并返回计划；确认后加 `--execute` 才移动。它复用内置事务脚本的算法（找开阔草地 → path_to → 必要时 force 重试）。

## `--force` 的挖掘语义

`mine_block` / `batch` / `dig_shaft` / `dig_tunnel` / `branch_mine` 支持 `--force`：

- 允许使用只剩 1 次耐久的镐子（否则 `tool_low`）。
- 允许用徒手/错误工具挖任何方块（否则 `wrong_tool`）。
- 用于你明确决定接受工具损耗/无掉落的场景；不要默认加。

## 返回字段

每个游戏工具响应包含当前玩家状态和该工具自己的结果：

- `ok` / `tool`：动作是否成功、工具名；`ok` 用 `1/0`
- `state`：属性-数字二元组，例如 `[["health",20],["food",16],["x",1],["openness",0.34]]`
- `dimension`：维度字符串（不在 state 二元组里）
- `inventory`：唯一一份；`used/total/free/full/fullness/slots`
- `inventory.slots`：`{index,id,count,durability?}`；耐久为纯数字
- `result`：该工具自己的结果（方块/物品/扫描/合成等），带大小上限
- `container_opened`：容器工具只返回这个数组，元素为 `{index,id,count}`；不返回 title/menuClass/containerId/slots
- `jobId` / `jobState`：异步任务字段
- `error` / `message`：失败原因（仅失败时）

普通槽位不返回物品名、`maxStackSize`、`damage`、`maxDamage`、`componentPreview`。
需要这些信息时调用 `component_preview index=<槽位> [scope=player|container]`。
`get_state` 只有一份 `inventory`；`path_to/walk_to/batch/walk` 的 `result` 不含 inventory/entities。
控制命令（`status`/`instances` 等）仍返回连接摘要。

- `inventory_swap.fromSlot` 是背包槽 0..35（0..8 快捷栏，9..35 主背包），不是容器菜单槽；`hotbarSlot` 是 0..8。

## 移动/拾取

- 3 秒没有显著位移，Bridge 会 `no_progress` 并停止；看到后停、探测、换路线，不要硬顶。
- 一次只提交一个移动目标，然后用 `query_job_status` 轮询到 `done/failed/cancelled` 再提交下一个。
- `path_to` 默认允许 Baritone 破障（`allowBreak` 默认 true）；不想破坏地形时显式 `allowBreak=false`。
- `walk_to` 只处理短距离直线/台阶；被工作台等实体方块挡住时改用 `path_to`，不要原地跳。
- `--force` 只用于玩家明确要求/已确认安全的场景；默认不要用。

## 岩浆/深坑保护

所有移动命令（`path_to`、`path_open`、`walk`、`walk_to`、`tower`、`boat_sail` 等）在 Bridge 层检查目的地/下一格：

- 岩浆：返回 `lava_risk`，不创建/立即打断 job。
- 深坑（>4 格落差）：返回 `deep_drop_risk`。
- 玩家明确要求忽略时，命令加 `--force`；结果会带对应标记。

## 下矿/远征前置

下矿前看 `player` 和 `inventory.fullness`：

- 主镐耐久无法从 CLI 读取时，不接长挖矿；只做短任务，直到 `player.health/food` 异常或玩家确认安全。
- 食物看 `player.food/saturation`；背包看 `inventory.fullness`，接近 1 先回地面。
- 出现低食物/背包满或 `error` 就立刻回地面，不原样重试。

## 失败与边界

- 先看 `error/code/message`，不要原参数连续重试。
- 破坏性动作先问玩家；玩家说停就停。
- 未知命令先 `cli {command:"tools"}`，不要猜。
- 不要用 `wait` 等 job；轮询 `query_job_status`。只有 `wait_event` 可短暂等待游戏事件。
- 插件只操作自己的游戏角色，不操作人类玩家客户端。
- `cli {command:"look_at x y z"}`：只改朝向，不移动。`walk_to` 支持 `targetdistance`（默认 0.5）。
- `cli {command:"drop_item ~ ~ ~ slot=5"}`：按 Minecraft `~` 坐标丢出物品，返回 dropped 或 cleared。
- `cli {command:"scan_eye x y z"}`：8×8 射线 ASCII，格子形如 `D[12]`；`D` 见 legend。
- `cli {command:"query_layer y=64"}`：返回 15×15 ASCII `map` 和 `legend`，不再返回 ids 数组。
- `cli {command:"mine_block x y z --force"}`：强制尝试挖掘，跳过工具等级/耐久/脚下方块等预检，不再因 `wrong_tool` 提前结束。
- `cli {command:"local_terrain"}`：5 层 9×9 地形图，~0 为脚下方块；空格空气、`+`可穿过、`~`静止流体、8 箭头流向、`.`上流、`x`下流、`*`实体方块。
