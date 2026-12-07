# 2026-12-07 · CLI 最小返回

## 问题

`cli` 每次把 tool-core 的完整结果原样返回，典型字段：

```text
stateSnapshot.scanSurface  250+ 方块
stateSnapshot.reachability 15×15
entities
inventory ×2
surfaceScan / areaScan
```

单次 100–110 KB，约 1.5–2 万 token；一次通关上百次动作，上下文必然耗尽。

## 新返回结构

`cli` 现在固定只返回：

```json
{
  "ok": true,
  "tool": "collect_item",
  "jobId": "j-...",
  "state": "done",
  "player": { "x": 338, "y": 73.5, "z": -23.1, "health": 20, "food": 20 },
  "inventory": { "usedSlots": 4, "freeSlots": 32, "totalSlots": 36, "full": false, "fullness": 0.11 },
  "infoTxt": ["..."]
}
```

规则：

- **不再返回** `stateSnapshot`、`scanSurface`、`reachability`、`entities`、
  `surfaceScan`、`areaScan`、`inventoryDetail`、`world` 或原始 `result`。
- 动作 job 只保留 `jobId/state`；失败保留 `error/message`。
- 每次动作后重新读一次 `get_state` 并只投影 `player`，避免 `collect_item/loot_chest`
  的旧快照滞后一步。
- `wait=false` 仍只返回 job 摘要，不返回原始 result。
- 背包只给占用程度：`usedSlots/freeSlots/full/fullness`，不返回槽位/物品明细。
- `infoTxt` 最多 8 条，每条最多 160 字符。

实现：

- [cli-view.mjs](<MCP Development/src/plugin/zff-mc/src/plugin/cli-view.mjs>)
- [main.mjs](<MCP Development/src/plugin/zff-mc/src/plugin/main.mjs>)
- [测试](<MCP Development/test/cli-view.mjs>)

## self_protect

`SelfProtect` 不再 `cancelAll`：

- 触发 escape 时只取消会争抢移动/操作的任务；
- **保留 `craft` / `smelt` / `inventory` job**；
- 受攻击时同样保留生产任务，再创建反击/逃跑。

## 验证

```text
node test/cli-view.mjs
CLI view OK: player/inventory/infoTxt only, <2 KB
```

测试构造了 5000 方块 surface、225 格 reachability、100 实体、36 槽 inventoryDetail，
最终输出仍为 189 字节级。

selfcheck：

```text
168 passed
```
