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

- `command` 必填；默认等 job 终态，返回 `{jobId,state,result}`。
- 参数用 `key=value`、`--key value` 或 `--args '{"..."}'`。
- 移动工具最大 `timeoutSeconds=60`。
- 常用位置参数：`mine_block x y z`、`path_to x y z`、`walk_to x z`、`collect_item <item_id>`。

## 每次响应先读玩家状态

`get_state` 等感知响应顶层有：

- `player`：health/maxHp/food/saturation/x/y/z/dimension/gameMode/alive/dead
- `stateSnapshot`：pos/hp/food/inventory/nearby/activeJob/movementStuck
- `delta`：inventory added/removed/changed、moves、drops
- `lastAction`、`alive` / `dead`

动作如果只返回 job，`cli` 默认会等到终态；不要只提交 job 就继续下一步。
`pending:true` 的掉落不能当无掉落。

## 移动/拾取

- 3 秒没有显著位移，Bridge 会 `no_progress` 并停止；看到后停、探测、换路线，不要硬顶。
- 一次只提交一个移动目标，等 `done/failed/cancelled` 再提交下一个。
- `--force` 只用于玩家明确要求/已确认安全的场景；默认不要用。

## 岩浆/深坑保护

所有移动命令（`path_to`、`path_open`、`walk`、`walk_to`、`tower`、`boat_sail` 等）在 Bridge 层检查目的地/下一格：

- 岩浆：返回 `lava_risk`，不创建/立即打断 job。
- 深坑（>4 格落差）：返回 `deep_drop_risk`。
- 玩家明确要求忽略时，命令加 `--force`；结果会带对应标记。

## 下矿/远征前置

下矿前必须读 `inventory_slots`/`item_info`：

- 主镐 `remaining/maxDamage >= 50%`，并带备用镐；没有备用镐不接长挖矿。
- 食物 ≥12、food ≥16、6 个空槽、方块/火把/水桶。
- 耐久 <25% 或剩余 <50 次、食物 <8、背包 ≤3 格：立即回地面。
- 同一耐久/食物失败两次，停矿补给；不要原样重试。

## 失败与边界

- 先看 `error/code/message`，不要原参数连续重试。
- 破坏性动作先问玩家；玩家说停就停。
- 未知命令先 `cli {command:"tools"}`，不要猜。
- `wait` 是唯一允许阻塞的客户端调用，最长 30 秒。
- 插件只操作自己的游戏角色，不操作人类玩家客户端。
