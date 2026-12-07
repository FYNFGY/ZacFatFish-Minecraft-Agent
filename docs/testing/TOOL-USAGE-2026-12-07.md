# 2026-12-07 · 工具统计异常

## 测量

当前 `tool-usage.json`：

```json
total: 29300
startedAt: 1794062960324
```

连续 3 秒快照，总数从 `29506` 涨到 `29520`，**没有调用任何工具**：

```text
delta = 14 / 3s
+ chat_history + get_state + query_env_info
+ inventory_slots + query_entities + scan_surface + reachable_synthese
+ job_status
```

## 原因

`ObservationCache` 每秒调用 6 个感知工具：

```js
get_state
query_env_info
scan_surface
query_entities
inventory_slots
reachable_synthese
```

这些调用走 `runtime.invoke()`，所以被 `ToolUsage.record()` 当成用户工具调用计数。
`job_status` 也被 CLI 的内部轮询计入。

因此正常玩几分钟，统计就会被这些“后台采样”淹没。

## 修复

1. `runtime.invoke(name,args,{internal:true})` 不写 usage。
2. `ObservationCache` 的 6 个调用全部标记 `internal:true`。
3. `LoopRuntime` 内部 `query_entities`、自动 `job_cancel` 标记 internal。
4. CLI 内部刷新 `get_state`、等待 job 的 `job_status` 使用 `__internal:true`，不计数。
5. 旧 v1 统计文件在加载时自动归档为：

```text
tool-usage.json.legacy-v1-<timestamp>
```

新统计从 0 开始，只记录真正的工具调用。

## 验证

```text
tool usage OK: internal observation calls excluded, v1 archived
CLI view OK: player/inventory/items/infoTxt/result, large snapshots stripped
CLI selfcheck 168 passed
tools selfcheck 170 passed
```

## 生效

重启 DSH 后加载新统计逻辑；旧统计会被备份，不会删除。
