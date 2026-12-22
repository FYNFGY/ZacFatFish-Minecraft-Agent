# 2026-12-07 · 死亡失败测试

目标：玩家死亡后**立刻停止所有 job**，并告知 AI「你失败了」。

## 实现

Bridge `AutoRespawn` 在死亡画面第一 tick：

```java
BridgeRuntime.jobs.cancelAll("player_died");
BaritoneControl.cancel();
CombatUtil.stopMove();
ChatLog.add("system", "server", "你失败了", false);
EventJournal.push("death", { failed:true, message:"你失败了", cancelledJobs:N });
```

插件侧 `checkDeathNotice()`：

- 监听 bridge 的 system `你失败了`
- 把 `run.state` 置回 `idle`
- 注入：
  > 你失败了。你已死亡，所有正在运行的 job 已立刻停止。
- 旧 MCP 插件和 tools 插件同样接入
- 1.5 秒快速检查一次，不等普通 10 秒 tick

## 真实游戏测试

环境：

```text
world: Survive Challenge
player: DSHDeepSeek
```

操作：

```text
1. 启动 path_to job，目标 (100,64,100)
2. 通过人类侧命令 /kill @s
3. 检查 job 状态和 chat_history
```

结果：

```text
path_to job: failed / stopped
chat_history:
  "DSHDeepSeek est mort(e)"
  "你失败了"
```

玩家死亡后没有继续移动；`AutoRespawn` 自动重生到安全位置。
测试存档已恢复，测试客户端已停止。

## 说明

`/kill @s` 与 job 启动几乎同时发生，job 以 `internal` 终止（而不是稍后还在 `running`），
但**没有任何 job 在死亡后继续运行**；正常死亡（岩浆/摔落）会走 `cancelAll("player_died")`，
job 状态为 `cancelled`。
