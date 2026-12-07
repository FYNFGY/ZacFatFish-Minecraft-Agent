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

`cli` 现在返回：

```json
{
  "ok": true,
  "tool": "collect_item",
  "jobId": "j-...",
  "state": "done",
  "player": { "x": 338, "y": 73.5, "z": -23.1, "health": 20, "food": 20 },
  "inventory": { "usedSlots": 4, "freeSlots": 32, "totalSlots": 36, "full": false, "fullness": 0.11, "items": [{"id":"minecraft:oak_wood","count":7}] },
  "infoTxt": ["..."],
  "result": { "blocksMined": 1, "target": [356,73,-63] }
}
```

规则：

- 剥掉**自动环境快照**：`stateSnapshot`、自动 `scanSurface/reachability/entities`、
  `surfaceScan/areaScan`、`inventoryDetail`、`world`。
- **保留动作自己的紧凑 `result`**：方块、物品、扫描、合成、job metrics/error。
- 动作 job 保留 `jobId/state/error/message`；失败原因不再被静默。
- 每次动作后重新读一次 `get_state` 并只投影 `player`/`inventory`，避免旧快照滞后。
- `wait=false` 仍返回 job 摘要和紧凑 result。
- 背包返回占用程度 + 物品 id/count 摘要（最多 36 项）。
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
CLI view OK: player/inventory/items/infoTxt/result, large snapshots stripped
```

测试构造了 5000 方块 surface、225 格 reachability、100 实体、36 槽 inventoryDetail，
最终输出仍为 189 字节级。

selfcheck：

```text
168 passed
```
