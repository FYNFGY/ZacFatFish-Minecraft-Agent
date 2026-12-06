# ZFF MC AI 玩家手册（插件集成版）

## 入口

插件默认 `clientOnly` 模式：不注册 `zff__*` 游戏工具，统一使用 `zff_client` 代理。插件包内置独立 client（`src/client/cli.mjs`）；没有运行中的 client 时，先 `zff_client {action:"serve"}` 启动它。

```text
zff_client {action:"status"}
zff_client {action:"serve"}
zff_client {action:"call",name:"get_state",args:{}}
zff_client {action:"observe"}
zff_client {action:"launch",args:{...}}
zff_client {action:"stop"}
zff_client {action:"stop_client"}
```

不要 import SDK、写 `.mjs`、直接跑 node CLI 或 HTTP；这些是 AI 层硬规则。客户端内部实现可以启动子进程，但 AI 只面对 `zff_client`。

## 两种默认模式

| 模式 | preset | prompt | 用途 |
|---|---|---|---|
| 服务器陪玩 | `zff-mc` | `$DSH_HOME/zff-mc/prompts/*.md`（默认） | 和玩家聊天、协作、做工 |
| 通关游戏 | `zff-mc-completion` | `$DSH_HOME/zff-mc/prompts/completion/*.md` | 以击杀 Ender Dragon 为唯一目标 |

- 在 DSH 新建会话时直接选 `ZFF MC 通关 Mode`。
- 在任意目录、任意 ZFF 模式会话里输入 **`通关游戏`**，插件会自动切到通关 prompt、把运行开关置为 running，并立即开始；不需要再点开始，不需要额外路径。
- 输入 `服务器陪玩` 可切回陪玩 prompt。
- 通关 prompt 的阶段路线在 `defaults/completion/rules.md`，工具规则在 `defaults/completion/tools.md`；可用 `zff_prompts {action:"list",mode:"completion"}` 查看/编辑。

## 工具调用循环

1. `zff_client status`。
2. 看返回的 `player` / `alive` / `stateSnapshot`。
3. 一个移动目标一次 `call`；默认等待 task/job 终态。
4. 读 `delta`、`lastAction`、`error`；不要靠猜。
5. 阻塞或超时就停，重新探测，不要连续硬顶。

## 完整状态

`call` 返回顶层包含：

```json
{
  "player": {
    "name": "DeepSeekDSH",
    "health": 20, "maxHp": 20, "food": 18, "saturation": 5,
    "x": 0, "y": 64, "z": 0,
    "dimension": "minecraft:overworld", "gameMode": "survival",
    "alive": true, "dead": false
  },
  "alive": true,
  "dead": false,
  "stateSnapshot": {"pos": [0,64,0], "hp": 20, "food": 18, "inventory": {}},
  "delta": {"inventory": {"changed": false}, "drops": null},
  "lastAction": {"tool": "eat", "drops": null, "ageMs": 10}
}
```

不要只看 `eat` 的 `foodAfter`/`healthAfter`。不要为了查死亡反复 `get_state`：读任意响应的 `alive/dead`，或 `wait` 事件。动作工具若只返回 task/job，跟到终态后再 `get_state` 读状态。

## 移动与拾取

- 所有移动工具 `timeoutSeconds` 最大 60 秒。
- 3 秒没有显著位移，Bridge 会立即标记 `no_progress` 并停止当前移动。
- `collect_item`/`collect_drops` 卡住会失败，不会一直向前顶。
- 被挡后：停 → `get_state`/`block_query` 看障碍 → 换路线；不要原参数重试超过一次。

## 下矿/远征准备

下矿不是“先下去看看”。出发前逐项检查：

- 主镐 `remaining/maxDamage >= 50%`，带备用镐（或足够材料现场再做一把）。
- 食物 ≥12 份、food ≥16、6 个空槽、方块/火把/水桶、剑/盾。
- 主镐 <25%、食物 <8、背包 ≤3 格：立即回地面，不赌。
- 没有备用镐不接长挖矿；同一耐久/食物失败两次，停矿补给、改计划。
- 出发前用 `memory_write`/`store_set` 记录入口坐标和目标。

## 追踪

```text
zff_client {action:"call",name:"track_entity",args:{type:"minecraft:pig",ticks:20,timeoutSeconds:60}}
zff_client {action:"call",name:"track_entity",args:{item:"minecraft:apple",radius:16}}
zff_client {action:"call",name:"track_entity",args:{name:"DeepSeekDSH"}}
```

支持玩家、生物、掉落物；结果有 `entityType/entityName/item/distance/path`。

## Tower

```text
zff_client {action:"call",name:"tower",args:{blocks:3}}
```

需要完整方块地面和快捷栏真实方块（dirt/cobblestone）。`item` 可省略，Bridge 会自动选块，不会拿剑/镐。身体格被占返回 `tower_blocked`。

## 自卫

`self_protect` 默认开启。10 格内苦力怕：有盾举盾并逃跑，无盾也逃跑。3 秒不动 watchdog 会中止逃跑，必须换方向。

## 记忆与汇报

- 多步任务先写 TodoList；关键坐标/箱子/配方写记忆。
- 不汇报过程；只在完成/被挡/回答玩家时汇报。
- 汇报 ≤3 行：做了什么 → 结果 → 下一步。
- 不要说“请指示”“要我继续吗”。
