# 2026-12-07 · mine_block 原地跳跃 / timeout

## 现象

调用：

```text
mine_block positions=[[356,73,-63],[357,73,-63],[358,73,-63],
  [357,74,-63],[358,74,-63],[357,72,-63],[358,72,-63]]
timeoutSeconds=180
```

玩家位置：

```text
x=355.7 y=74.5 z=-63.3
```

游戏内表现为原地反复跳跃，AI 在等 timeout。

## 实际 job

`j-17-97489c`：

```json
{
  "tool": "mine_block",
  "state": "failed",
  "error": "no_progress",
  "metrics": {
    "total": 7,
    "blocksMined": 0,
    "failed": 1,
    "target": [356, 73, -63],
    "results": [{
      "pos": [356, 73, -63],
      "result": "failed",
      "reason": "no_progress",
      "ticks": 36
    }]
  }
}
```

第一个目标 `[356,73,-63]` 是**玩家脚下方块**（玩家脚在 y=74）。从站立位置挖支撑块，
客户端预测很快回滚，36 tick 后 `no_progress`。

后续 `collect_drops` 也超时：

```text
j-19-d078ca  collect_drops  timeout  collected=0 initial=4
j-1a-9da02f  collect_drops  running
```

掉落物在脚下/格子内，`CollectDropsTask` 的原地跳会不断改变垂直距离，旧逻辑把“跳”
当成移动，导致 `noMoveTicks` 一直清零，最后拖到 timeout。

## 两个 bug

### 1. CLI 把 failed 报成 done

`job_status` 顶层 `state` 是 **task 状态**（done），真正的 job 状态在
`result.state`（failed）。旧代码优先读顶层，所以截图显示：

```json
{"state":"done","jobId":"j-17-97489c"}
```

AI 以为成功，继续提交采集任务。

修复：优先读 `raw.result.state` / `raw.job.state`，并在 `buildCliView` 里统一校正；
failed/cancelled 时 `ok:false`。

### 2. 脚下方块 / 脚下掉落物

- `MineExecutor` 拒绝目标等于脚下支撑块，返回 `invalid_target`，不再跑 36 tick 后失败。
- `CollectDropsTask` / `CollectItemTask`：
  - 不再把垂直跳跃算作有效移动；
  - 掉落物在脚下且水平距离 <0.5 时立即 `no_progress`，不再原地跳到 timeout。

## 验证

```text
job j-17-97489c -> state=failed, error=no_progress
CLI view now reports state=failed, ok=false
CLI view test: passed
```

## 生效

- 重启 Minecraft 加载新的 `ZFF Bridge.jar`
- 重启 DSH 加载新的 CLI job 状态投影

当前已取消遗留的 `collect_drops`，没有 active job。

## 后续：跳跃仍出现的原因

后续日志出现：

```text
java.lang.NoClassDefFoundError: dev/mcp/bridge/TowerJob
```

这是**游戏运行中直接替换 ZFF Bridge.jar** 导致的类加载器不一致：旧类还在 JVM 里，
新类文件已换掉，Bridge 的新修复没有真正生效。所以此前的反跳跃补丁没有加载。

另外确认了 `collect_drops` 的跳跃路径：

```java
if (player.horizontalCollision && player.onGround()) player.jumpFromGround();
```

掉落物在低矮空间/头顶被方块挡住时，这个分支仍会跳；旧 `noMoveTicks` 又把跳跃的
垂直位移算作移动，导致永远不会在 3 秒时失败。

新增：

- 采集任务在头顶有碰撞方块时**不再跳**
- 掉落物在脚下/格子内仍立即 `no_progress`
- 垂直跳跃不再计入有效移动

必须**先完全退出游戏进程，再启动**，不能只换 jar 热加载。
