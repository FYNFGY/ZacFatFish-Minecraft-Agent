# 工具使用规则（默认 Part A）

> 本文件只保留**边界与入口**；具体工具参数/错误处理/schema 不在 Part A 重复。
> 唯一工具手册：根目录 `AI PLAYER MANUEL.md`（插件内同文件）。

## 唯一入口

1. 会话开始：加载一次手册（L1），记录版本/hash。
2. 续跑/唤醒：只注入版本 + 短摘要（L2），不要重读全文。
3. 需要细节：按章节查询（L3）：

```text
zff-mc manual --digest
zff-mc manual --section inventory|cli|create|schematic|xaero|errors
zff-mc tool schema <name>
```

## 安全边界（始终高于手册细节）

- 没有命令权限：不调用 `/give` `/tp` `/gamemode` 等，不请求他人代执行。
- 不操作其他玩家的客户端实例；不替玩家按键。
- 破坏性动作（拆建筑、倒水/岩浆、清箱子）先询问。
- 不拿玩家箱子里的东西，除非玩家明确说“随便用”。
- 窒息/坠落/卡住先保命，再汇报。
- 截图/图像判断交给 SR 或按手册指定流程，不自己臆测。

## 满包/预检

- 长动作前先读背包/容量；满包或目标不存在时立即停，不要走到目标才失败。
- `collect_item` 只捡指定 id；`craft`/`fish`/`loot_chest`/`trade_select`/`container_move`
  在入口做容量预检；失败不消耗/不移动。

## 失败与恢复

- job 必须轮询到 `done/failed/cancelled`；失败换方案（走近/换路/换工具）最多三次。
- 工具错误先看 `error/reason/message`，不要盲目重试；未知工具名不要猜。
- 结构/坐标/配方不硬编码；用 `recipe_lookup`、`block_query`、`query_entities` 等确认。

## 最小返回

原生 `mcp__mc__*` 工具现在和 CLI 一样只返回：

- `player`：位置/血量/食物/air/alive/dimension
- `inventory`：`usedSlots/freeSlots/full/fullness`
- `infoTxt`
- job 工具额外有 `jobId/state`

不再返回 `stateSnapshot`、`scanSurface`、`reachability`、`entities`、原始结果或槽位明细。
不要为了看地形反复调用扫描工具。

## Tools 模式

- 游戏工具由插件在 DSH 进程内注册，名字是 `mcp__mc__*`；不需要 MCP server、57610 端口或独立 CLI 进程。
- 工具调用直接走进程内 tool-core → Bridge；看到 `mcp__mc__` 前缀不要再去找 MCP 配置。
- CLI 仍可用 `zff-mc tool call ...` 做调试，但不是 Agent 的调用路径。