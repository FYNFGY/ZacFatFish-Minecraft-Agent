# 2026-12-07 · 三场景真实游戏测试

环境：

```text
Minecraft 1.21.1 / NeoForge 21.1.228 / ZFF Bridge 0.2.0
world: Survive Challenge
player: DSHDeepSeek
```

测试使用人类侧 `/fill`、`/tp`、`/summon` 搭场景；游戏内 AI 工具只调用 `path_to` / `walk_to` / `collect_item`。
测试结束后已用 `D:\mc\survive-challenge-backup-20261207` 恢复存档，`allowCommands` 已回到 0。

## 场景 1 — 岩浆池上方平台

搭建：

```text
平台:   x=-188..-186, y=-60, z=102..104
岩浆:   x=-190..-184, y=-62, z=100..106
空气层: y=-61..-59
玩家:   -186.5, -59, 103.5
目标:   -184, -59, 103（平台外，正下方是岩浆）
```

默认移动：

```json
{"ok":false,"error":"lava_risk",
 "message":"lava below -184, -59, 103 at y=-62; use force:true (--force) to override"}
```

结果：**未创建移动 job，玩家留在平台。**

强制移动：

```json
walk_to {x:-184,z:103,range:0.5,maxTicks:100,force:true}
```

结果：玩家被强制带出平台并进入岩浆，`damage_log` 记录：

```text
cause=lava, healthBefore=20 -> ... -> 1 -> 0
position=(-183.38,-62,102.88)
```

玩家死亡并重生。**符合预期：默认打断，`--force` 跳过提醒。**

## 场景 2 — 墙外掉落物

搭建：

```text
平台: x=-182..-168, y=84, z=68..80
墙:   x=-176, y=85..87, z=70..78
玩家: -179.5, 85, 74.5
钻石: -171.5, 85, 74.5（墙外）
```

直接 `collect_item`：

```json
{"jobId":"j-4-985705","state":"failed","error":"no_progress","metrics":{"collected":0,"remainingInRange":1}}
```

结论：`collect_item` 是直线接近，**不会自动绕墙**；墙挡住约 3 秒后 `no_progress`。

改用 `path_to` 绕过墙：

```json
path_to {x:-172,y:85,z:74,range:1}
=> {"jobId":"j-6-474375","state":"done","metrics":{"distanceLeft":0.33}}
```

到达墙外后再 `collect_item`：

```text
玩家位置 -> (-171.79, 85, 75.8)
钻石数量 1 -> 2
```

结论：**`path_to` 能绕行有限长度的墙，随后 `collect_item` 可拾取。**
当前限制：`collect_item` 单独调用不会自动寻路绕障。

## 场景 3 — 封闭围墙内捡外部掉落物

搭建：

```text
封闭围墙: x=-162..-158, y=85..87, z=72..76
内部:     x=-161..-159, y=85..87, z=73..75
玩家:     -159.5, 85, 74.5
绿宝石:   -157, 85, 74（墙外）
```

直接 `collect_item`：

```json
{"jobId":"j-9-b1e669","state":"failed","error":"timeout",
 "metrics":{"collected":0,"remainingInRange":1}}
```

结果：**采集失败，收集 0，绿宝石仍在外面。** 玩家未死亡。
符合预期：封闭墙不可绕行。

## 结论

| 场景 | 预期 | 实际 |
|---|---|---|
| 1 岩浆平台 | 默认打断；`--force` 死亡 | 通过 |
| 2 有限墙绕行 | 工具绕墙拾取 | `collect_item` 单独失败；`path_to` + `collect_item` 通过 |
| 3 封闭围墙 | 直接失败 | 通过（`timeout`，收集 0） |

场景 2 的 `collect_item` 自动绕障是当前待改进点；本次测试用 `path_to` 作为绕行工具完成拾取。
