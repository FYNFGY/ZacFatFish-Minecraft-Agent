# 持久 CLI（WSL 式）

## 启动

```powershell
bin\zff-client.exe -- --workspace <workspace> [--home <home>] [--state-dir <dir>] [--json]
```

- `--` 进入持久 shell：同一 client、连接和 task 不会随每条命令结束。
- 没有运行中的 client 时，shell 在进程内启动 server；已有 `client.json` 时直接 attach。
- `--json` 输出逐条 JSON，适合被 Agent 通过 stdin/stdout 驱动。
- `exit`/`quit` 结束 shell；它拥有的游戏也会停止。

## 命令

```text
status
instances
connect <instance-id>
disconnect
tools
call <tool> [--args JSON | --args-file FILE] [--no-wait] [--timeout SEC]
observe
tasks
task <taskId>
cancel <taskId>
wait [--seconds N]
track_entity ...
tower ...
mods
packages
install <file.zpck>
launch ...
game
stop
stop_all
exit
```

`call` 默认等待 task/job 结束；`--no-wait` 只提交并返回 taskId/jobId。默认输出是精简状态（保留 player/stateSnapshot/delta/lastAction，去掉大 observation）；需要完整扫描时加 `--full`。

## 参数

优先使用 `--args-file`（UTF-8、允许 BOM）：

```json
{ "x": 100, "y": 64, "z": 100, "range": 2, "timeoutSeconds": 60 }
```

```powershell
bin\zff-client.exe call path_to --args-file C:\tmp\path.json
```

## 状态与掉落

每次响应都带：

- `player`：health/maxHp/food/saturation/x/y/z/dimension/gameMode/alive/dead
- `stateSnapshot`：pos/hp/food/inventory/nearby/activeJob
- `delta`：inventory added/removed/changed、moves、drops
- `lastAction`：上一次动作的 tool/state/jobId/drops/inventory/ageMs

挖掘未完成时 `delta.drops.pending:true`；完成无掉落时 `none:true`；有掉落时 `items`。

## 移动/拾取/追踪/塔

- 所有移动工具 timeout 最大 60 秒。
- 3 秒没有显著位移 -> Bridge 返回 `no_progress` 并停止；换路线，不要硬顶。
- `collect_item`/`collect_drops` 卡住会失败，不会再无限向前。
- `track_entity` 支持 `entityId/type/name/item`，覆盖玩家、生物、掉落物。
- `tower` 需要完整地面和快捷栏真实方块；`item` 可省略。

## 一次性命令

`bin\zff-client.exe call ...` 在无 server 时启动一次性 client；长任务、容器/GUI、连续路径必须用 `--` 持久 shell。
