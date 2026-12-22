# 2026-12-07 · 移动 / collect_item 场景测试

环境：

```text
Minecraft 1.21.1 / NeoForge 21.1.228 / ZFF Bridge 0.2.0
world: Survive Challenge
player: DSHDeepSeek
新增：collect_item 内部 Baritone 寻路，失败返回 no_path
```

场景搭好后用人类侧 `/fill`、`/tp`、`/summon`；AI 侧只调用移动/采集工具。
测试结束后恢复备份存档并关闭测试客户端。

## 场景 1 — 岩浆池上方平台

```text
平台: x=-188..-186, y=-60, z=102..104
岩浆: x=-190..-184, y=-62, z=100..106
玩家: -186.5, -59, 103.5
目标: -184, -59, 103
```

默认 `path_to`：

```json
{"ok":false,"error":"lava_risk",
 "message":"lava below -184, -59, 103 at y=-62; use force:true (--force) to override"}
```

结果：停止，不创建移动 job。

`walk_to ... force:true`：

```text
damage_log: cause=lava, health 20 -> ... -> 1 -> 0
position=(-183.38,-62,102.88)
```

结果：死亡并重生。符合预期。

## 场景 2 — 有限墙外掉落物（collect_item 自包含寻路）

```text
平台: x=-190..-180, y=-51, z=98..108
墙:   x=-184, y=-50..-48, z=100..106
玩家: -185.5, -50, 103.5
钻石: -181, -50, 103
```

直接调用：

```json
{"jobId":"j-1-d809fd","state":"done",
 "metrics":{"collected":1,"remainingInRange":0,"distance":1.37,"pathing":false}}
```

结果：**`collect_item` 自己启动 Baritone，绕过墙并拾取钻石。**
不再需要手动先 `path_to`。

## 场景 3 — 封闭围墙

```text
封闭围墙: x=-170..-166, y=-50..-48, z=101..105
内部:     x=-169..-167, y=-50..-48, z=102..104
玩家:     -167.5, -50, 103.5
绿宝石:   -163, -50, 103（墙外）
```

直接调用：

```json
{"jobId":"j-2-f39fa0","state":"failed","error":"no_path",
 "metrics":{"collected":0,"remainingInRange":1,"distance":7.83,"pathing":true}}
```

结果：**寻路失败，快速返回 `no_path`，不再拖到 timeout。**

## 补充 — collect_item 跨岩浆

```text
平台: x=-158..-156, y=-51, z=101..105
岩浆: y=-52
玩家: -156.5, -50, 103.5
钻石: -153, -50, 103
```

结果：

```json
{"jobId":"j-3-8d5054","state":"done",
 "metrics":{"collected":0,"remainingInRange":0,"distance":4.23}}
```

玩家位置保持 `(-156.5,-50,103.5)`，健康 20；没有直接走进岩浆。
掉落物掉进岩浆后消失，因此 `collected=0 / remaining=0`。

## 结论

| 场景 | 结果 |
|---|---|
| 1 岩浆平台 | 默认 `lava_risk`；`--force` 后死亡，符合预期 |
| 2 有限墙 | `collect_item` 自包含寻路，成功拾取 |
| 3 封闭围墙 | `collect_item` 返回 `no_path`，收集 0 |
| 额外：跨岩浆 | 玩家不落岩浆，健康 20 |

`collect_item` 现在不会用直线速度硬穿障碍；路径失败会返回明确错误。
