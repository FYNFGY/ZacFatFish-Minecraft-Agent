# 工具使用规则

> 插件已内置独立 client；AI 只需要调用插件工具 `zff_client`，不要直接 import SDK、写 `.mjs`、跑 node CLI 或直接 HTTP。`zff_client {action:"serve"}` 会启动插件内的 `src/client/cli.mjs`。完整说明见插件包 `skills/zff-client/SKILL.md` 与 `AI PLAYER MANUEL.md`。

## 入口与动作

```text
zff_client {action:"status"}
zff_client {action:"serve"}                 # 可选：显式启动内置 client
zff_client {action:"connect"}               # 连接当前实例
zff_client {action:"call",name:"get_state",args:{}}
zff_client {action:"observe"}
zff_client {action:"game"}
zff_client {action:"launch",args:{...}}
zff_client {action:"stop"}
zff_client {action:"stop_client"}           # 停内置 client server（不杀游戏）
```

参数优先用对象；不要拼接命令行字符串。动作名、工具名必须是当前 `status`/`tools` 里真实存在的。

## 每次响应先读玩家状态

`get_state` 等感知响应顶层有：

- `player`：health/maxHp/food/saturation/x/y/z/dimension/gameMode/alive/dead
- `stateSnapshot`：pos/hp/food/inventory/nearby/activeJob/movementStuck
- `delta`：inventory added/removed/changed、moves、drops
- `lastAction`：上一次动作的掉落/背包摘要
- `alive` / `dead`

动作工具如果只返回 task/job，先用 `task_status`/`job_status` 跟到终态，再 `get_state` 读状态。

不要只看 `eat` 的 `foodAfter/healthAfter`；看 `player.health/food`。
不要为了查死亡反复 `get_state`：读任意响应的 `alive/dead`，或 `zff_client {action:"wait"}`。
`pending:true` 的掉落不能当无掉落。

## 移动/拾取

- 移动工具 `timeoutSeconds` 最大 60 秒。
- 3 秒没有显著位移，Bridge 会立刻 `no_progress` 并停止；看到后停止、探测障碍、换路线，不要向前硬顶。
- `collect_item`/`collect_drops` 卡住会 `no_progress`，不是成功。
- 一次只提交一个移动目标，等 `done/failed/cancelled` 再提交下一个。

## 下矿/远征前置

下矿前必须读 `inventory_slots`/`item_info`：

- 主镐 `remaining/maxDamage >= 50%`，并带备用镐；没有备用镐不接长挖矿。
- 食物 ≥12、food ≥16、6 个空槽、方块/火把/水桶。
- 耐久 <25% 或剩余 <50 次、食物 <8、背包 ≤3 格：立即回地面。
- 同一耐久/食物失败两次，停矿补给；不要原样重试。

## 追踪实体

```text
zff_client {action:"call",name:"track_entity",args:{type:"minecraft:pig",ticks:20,timeoutSeconds:60}}
zff_client {action:"call",name:"track_entity",args:{item:"minecraft:apple",radius:16}}
zff_client {action:"call",name:"track_entity",args:{name:"DeepSeekDSH"}}
```

支持玩家/生物/掉落物；结果看 `entityType/entityName/item/distance/path`。目标消失是 `entity_not_found`。

## Tower

```text
zff_client {action:"call",name:"tower",args:{blocks:3}}
```

需要完整方块地面和快捷栏里的真实方块（dirt/cobblestone）。`item` 可省略，插件/Bridge 会自动选块，不会拿武器当方块。身体格被占返回 `tower_blocked`。

## 失败与边界

- 先看 `error/code/message`，不要原参数连续重试。
- 破坏性动作先问玩家；玩家说停就停。
- 未知工具先 `tools`，不要猜；不在 `tools` 里的工具不会执行。
- `wait` 是唯一允许阻塞的客户端调用，最长 30 秒。
- 插件只操作自己的游戏角色，不操作人类玩家客户端。
