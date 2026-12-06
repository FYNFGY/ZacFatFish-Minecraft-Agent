---
name: zff-client
description: Use when an AI or harness needs to control, observe, launch, or debug the standalone ZFF Minecraft client. CLI-only: always run the published zff-client.exe, never node/src scripts, SDK imports, or direct HTTP.
---

# ZFF Client — CLI Only

## 两种入口

- **DSH 插件内**：只调用插件工具 `zff_client`；插件包内置 client，`{action:"status"}` 查看，未运行时 `{action:"serve"}` 启动内置 client，`{action:"call",name:"...",args:{...}}` 调工具。不要直接运行 node CLI。
  - 插件有两套默认模式：服务器陪玩（`zff-mc`）和通关游戏（`zff-mc-completion`）。
  - 在任意目录的 ZFF 会话输入 `通关游戏`，插件会自动切到通关 prompt 并开始，无需 ▶。
- **独立命令行**：使用发布版 `bin\zff-client.exe`。不要用 `node src/client/cli.mjs`。

## 绝对规则

- **只运行发布包 `bin\zff-client.exe`**。
- **禁止** `node src/client/cli.mjs` / 任何 node 脚本；**禁止** import SDK、写 `.mjs` 编排脚本、直接 fetch/HTTP。
- 缺能力时报告缺的 CLI 子命令，补 CLI 后再做；不要绕过 CLI。
- 旧 `zff__` 插件工具名不能再用于新操作。

```powershell
bin\zff-client.exe -- --workspace <workspace> --home <workspace>\.zff-client-home
# 或一次性命令（全局参数必须放在子命令之后）
bin\zff-client.exe call get_state --home <workspace>\.zff-client-home --args "{}"
```

如果没有 `bin\zff-client.exe`，报告“缺少发布版 CLI”，不要退回 node。

- 始终显式给 `--home` 一个可写目录；默认 `%LOCALAPPDATA%\zff-client` 在部分机器会 `EPERM`。
- `--home`/`--workspace` 放在 `call` 等子命令**之后**，不要放在 `call` 前面。

## 1. 会话与实例

首选持久 shell（同一进程、连接和 task 不丢）：

```powershell
bin\zff-client.exe -- --workspace <workspace>
```

进入后：

```text
status
instances
connect <instance-id>
tools
call <tool> --args-file <args.json>
task <taskId>
exit
```

- `occupied:true` 不要抢 lease。
- 一个 client 只拥有一个游戏；第二个游戏用不同 `--home`。
- `call` 默认等待 task/job 完成；`--no-wait` 才异步。

## 2. 每次响应必须读完整状态

感知调用（`get_state`、`query_entities`、`walk_to` 等直接完成的调用）顶层应带：

```json
{
  "player": {
    "name": "...", "health": 20, "maxHp": 20, "food": 18,
    "saturation": 5, "x": 0, "y": 64, "z": 0,
    "dimension": "minecraft:overworld", "gameMode": "survival",
    "alive": true, "dead": false
  },
  "alive": true,
  "dead": false,
  "stateSnapshot": {
    "pos": [0, 64, 0], "hp": 20, "maxHp": 20, "food": 18,
    "saturation": 5, "dimension": "...", "gameMode": "survival",
    "inventory": {}, "nearby": {}, "activeJob": null
  },
  "delta": { "inventory": { "changed": false }, "drops": null },
  "lastAction": { "tool": "...", "drops": null, "ageMs": 0 }
}
```

规则：

- **不要只看 `eat` 的 `foodAfter/healthAfter`**；必须看顶层的 `player`。
- 不要为了确认死亡反复 `get_state`：读任意响应的 `alive/dead`，或 `wait` 事件。
- 死亡/重生时 `alive:false, dead:true`；继续前先等待 `alive:true`。
- `stateSnapshot`/`player` 为 null 时说明还没进世界，重试而不是猜。
- 动作工具若只返回 task/job，先跟到终态，再 `get_state` 读状态。
- `lastAction` 能看到上一次挖掘/动作的掉落结果；`drops.pending:true` 表示还不能判断。

## 3. 移动工具的统一规则

所有移动工具（`path_to`、`path_open`、`path_open_ex`、`walk`、`walk_to`、`walk_dir`、`boat_sail`、`tower`、`collect_item`、`collect_drops`、`mlg_water`）：

- **timeoutSeconds 最大 60 秒**；不要传 300/600。
- 如果 **3 秒没有显著位移**，Bridge 会返回/标记 `no_progress` 并停止当前移动；立即停下，重新探测，不要继续向前硬顶。
- 一次只提交一个移动目标；等 `done/failed/cancelled` 再提交下一个。
- 失败后先 `get_state`/`block_query` 看障碍，不要原参数重试超过 1 次。

```text
call path_to --args-file path.json       # timeoutSeconds <= 60
task <taskId>
```

## 4. 拾取：卡住必须停

```text
call collect_item --args-file collect.json
call collect_drops --args-file drops.json
```

- 路被挡住时最终应是 `failed: no_progress`，不是成功。
- 看到 `no_progress`：停止，检查障碍/掉落物位置，改路线；不要连续重试。
- 背包满/目标不存在会在入口返回，不要先跑过去。
- 拾取完成后查 `delta.inventory`；自动拾取可能没有 `delta.drops.items`。

## 5. 追踪实体

`track_entity` 支持按 id、类型、名字或掉落物 id 追踪玩家/生物/掉落物：

```json
{"type":"minecraft:pig","ticks":20,"timeoutSeconds":60}
{"name":"DeepSeekDSH","ticks":20,"timeoutSeconds":60}
{"item":"minecraft:apple","radius":16,"ticks":20,"timeoutSeconds":60}
{"entityId":123,"ticks":20,"timeoutSeconds":60}
```

返回 `entityId/entityType/entityName/item`、`dx/dy/dz`、`distance`、`path`、`yaw`、`vertical`。最长 60 秒；目标消失返回 `entity_not_found`。

## 6. 塔（tower）

```text
call tower --args "{\"blocks\":3}"
```

- 必须站在**完整方块地面**上。
- 快捷栏必须有**真实方块物品**（dirt/cobblestone 等）；`item` 可省略，Bridge 自动选第一个方块物品，不会拿剑/镐。
- 身体格被占会 `tower_blocked`；头顶软方块会由 job 挖开。
- 失败先 `hotbar`/`get_state` 检查地面和方块，不要连续重试。

## 7. 自卫与苦力怕

- `self_protect` **默认开启**；不要随意关闭。
- 10 格内出现苦力怕：有盾举盾，同时创建逃跑 job；无盾也逃跑。
- 逃跑 job 使用 3 秒不动 watchdog；看到 `no_progress` 立即停，换方向。

## 8. 下矿/远征前置

- 下矿前读 `inventory_slots`/`item_info`：主镐 `remaining/maxDamage >= 50%`，并带备用镐。
- 食物 ≥12 份、food ≥16、6 个空槽、方块/火把/水桶齐全；缺一项先补给。
- 主镐 <25%、食物 <8、背包 ≤3 格：立即返回地面。
- 没有备用镐不接长挖矿；同一耐久/食物失败两次就停矿改计划。

## 9. 工具选择

```text
call get_state --args "{}"
call block_query --args-file block.json
call query_entities --args "{\"radius\":24}"
call track_entity --args-file track.json
call mine_block --args-file mine.json
call collect_item --args-file collect.json
```

- 不在 `tools` 里的工具不要猜；会返回 `tool_unavailable_mod`/`unknown_tool`。
- 参数优先 `--args-file`（UTF-8/BOM JSON）。CLI 默认输出精简状态；只有需要完整扫描时才加 `--full`。
- root 工具：`task_list`、`task_status`、`task_cancel`、`run_script`、`memory_*`、`observe`。
- 只有 `wait` 允许阻塞，最长 30 秒；不要用 sleep 猜完成。

## 9. 启动/停止

```powershell
# PCL 有头实例：必须显式 java
bin\zff-client.exe launch --provider java --version "假期增援计划" `
  --game-dir "<PCL .minecraft>\versions\假期增援计划" `
  --base-dir "<PCL .minecraft>" --server zmcp3.rhymc.com:1069 `
  --headed --offline --username DeepSeekDSH

bin\zff-client.exe game
bin\zff-client.exe stop
```

- `launch` 没有隐式 provider；HMC 只用于 HMC 自己的 profile。
- HMC 不能设置离线用户名；PCL 的 DeepSeekDSH 必须用 Java。
- 一个 client 只启动一个游戏；`stop` 杀整棵进程树。

## 10. 常见错误

| 错误 | 处理 |
|---|---|
| `no_progress` | 位置 3 秒没显著变化；停止、探测障碍、换路线，不要硬顶 |
| `entity_not_found` | 追踪目标消失/超出范围；重新 `query_entities` |
| `tool_unavailable_mod` | 缺 mod 或 `.zpck`；查 `mods`/`packages` |
| `not_loaded` | 还没进世界；等待后重试，不要猜坐标 |
| `client_not_running` | 启动 `serve` 或使用持久 `--` |
| `instance_occupied` | 换实例或让对方释放 |
| `tower_blocked` | 身体格被挡；先清障 |
| `tower` 无方块 | 把 dirt/cobblestone 放到快捷栏 |

## 11. 参考文档

- [references/TOOL-PROTOCOL.md](references/TOOL-PROTOCOL.md)
- [references/TOOL-CATALOG.md](references/TOOL-CATALOG.md)
- [references/CLI-REPL.md](references/CLI-REPL.md)
- [references/AI-PLAYER-MANUAL.md](references/AI-PLAYER-MANUAL.md)
