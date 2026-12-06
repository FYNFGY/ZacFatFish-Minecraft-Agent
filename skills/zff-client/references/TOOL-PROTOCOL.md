# 工具协议：execute → observe → decide

## 调用入口

```powershell
bin\zff-client.exe call <tool> --args-file <args.json>
```

持久 shell 内：

```text
call <tool> --args-file <args.json>
```

不要用 `node`、SDK、HTTP 或 `zff__` 插件工具名调用新操作。

## 成功返回

```json
{
  "ok": true,
  "tool": "path_to",
  "taskId": "t-xxxxxxxx",
  "state": "done",
  "jobId": "j-1-xxxx",
  "player": {
    "health": 20, "maxHp": 20, "food": 18, "saturation": 5,
    "x": 100, "y": 64, "z": 100, "dimension": "minecraft:overworld",
    "gameMode": "survival", "alive": true, "dead": false
  },
  "alive": true,
  "dead": false,
  "stateSnapshot": {
    "pos": [100, 64, 100], "hp": 20, "food": 18,
    "inventory": {}, "nearby": {}, "activeJob": null
  },
  "delta": {
    "inventory": { "changed": false, "added": [], "removed": [], "adjusted": [] },
    "drops": null
  },
  "lastAction": { "tool": "mine_block", "drops": { "none": true }, "ageMs": 500 },
  "observation": {}
}
```

- `player` 是每次调用都必须检查的完整玩家状态。
- `alive/dead` 用于死亡判断；不要反复 `get_state` 查死亡。
- `lastAction` 是最近一次动作的掉落/背包摘要。
- `delta.drops` 只属于当前挖掘调用；`pending:true` 时不能当无掉落。

## 异步行为

- 行为工具立即返回 `taskId`/`jobId`；CLI `call` 默认等待终态。
- `task_status`/`task_cancel` 查/取消。
- 感知/基础工具通常直接带 `result`。
- 移动工具 timeout 最大 60 秒；3 秒无显著位移由 Bridge 标记 `no_progress`。

## 错误

```json
{ "ok": false, "tool": "...", "taskId": "...", "error": { "code": "no_progress", "message": "..." } }
```

错误仍附观察快照。`no_progress` 表示移动被挡，不要硬顶。

## wait / run_script

`wait` 是唯一允许阻塞的调用，最多 30 秒。`run_script` 仅限根工具脚本，不能访问 fs/网络/进程；不要用它绕过 CLI 规则。
