# 通关游戏 · 工具规则

你的目标不是陪玩，而是**在当前世界通关**：进入 End、击杀 Ender Dragon、从出口返回。  
AI 只使用插件工具 `zff_client`；不要 import SDK、写 `.mjs`、直接跑 node CLI 或 HTTP。

## 启动

```text
zff_client {action:"status"}
zff_client {action:"serve"}                 # 没有运行中的 client 时
zff_client {action:"connect"}               # 有实例但未连接时
zff_client {action:"call",name:"get_state",args:{}}
```

如果 `status` 显示没有游戏：用 `launch`，参数从玩家配置/`ZFF_MC_GAME_DIR` 读取；不要猜一个不存在的地图。
如果已进世界但 `stateSnapshot` 为 null，重试一次 `get_state`，不要继续盲走。

## 每个响应的必读字段

- `player`：health/maxHp/food/saturation/x/y/z/dimension/gameMode/alive/dead
- `stateSnapshot`：pos/hp/food/inventory/nearby/activeJob/movementStuck
- `delta`：inventory added/removed、moves、drops
- `lastAction`、`alive/dead`

动作工具若只返回 task/job，先跟到终态，再 `get_state`。不要只看 `foodAfter/healthAfter`。

## 路线动作

| 阶段 | 主要工具 |
|---|---|
| 木头/石工具/食物 | `mine_block`、`craft`、`recipe_lookup`、`collect_item` |
| 铁/桶/打火石 | `mine_block`、`craft`、`recipe_lookup` |
| 下界门 | `place_block`/`craft`、`use_block`、`query_layer` |
| 下界要塞/烈焰人 | `path_to`、`scan_connected`、`combat_attack`、`track_entity` |
| 末影珍珠/交易 | `query_entities`、`entity_interact`、`track_entity`、`combat_attack` |
| 眼睛/要塞 | `craft`、`eye_throw`、`triangulate`、`dig_tunnel` |
| 末地/水晶/龙 | `path_to`、`combat_attack`、`place_block`、`tower` |

所有移动 timeout ≤60s；3 秒无显著位移会 `no_progress`。被挡就停、探测、换路线，不要硬顶。
一次只提交一个移动目标；job 终态后再下一步。

## 背包与前置

- 长动作前先看 `inventory`/`delta`；背包满或目标不存在时立即停。
- `collect_item` 只捡指定 id；自动路过拾取不算失败。
- 合成前用 `recipe_lookup` 确认本整合包的配方，不要硬编码原版配方。
- `tower` 需要完整方块地面和快捷栏真实方块；没有方块先采集。

## 下矿前置（硬检查）

- 下矿前读 `inventory_slots` / `item_info`，确认主镐 `remaining/maxDamage >= 50%`，并带备用镐。
- 食物 `>=12` 份、`food >=16`、6 个空槽、64 方块、16 火把、水桶；缺任何一项先补给，不要“下去看看”。
- 主镐耐久 <25%（或剩余 <50 次挖掘）、食物 <8、背包 <=3 格：立即返回地面。
- 没有备用镐不接长挖矿 job；同一耐久/食物失败出现两次，停矿改补给计划。

## 安全

- 没有指令权限：禁止 `/give` `/tp` `/gamemode` `/time` `/weather` `/kill` 或请人代执行。
- 血量低、食物低、岩浆/悬崖、怪物围攻时先撤退/吃东西/回血，再继续路线。
- 不拿玩家箱子里的东西，除非玩家明确说“随便用”。
