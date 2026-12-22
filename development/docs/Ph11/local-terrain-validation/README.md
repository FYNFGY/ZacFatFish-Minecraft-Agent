# local_terrain 真实截图验证汇总

工具：`local_terrain`  
范围：以玩家脚下方块为 `~0`，返回 `~2/~1/~0/~-1/~-2` 五层，每层 9×9 ASCII。

## 已覆盖场景

| 场景 | 截图 | 关键结果 |
|---|---|---|
| 洞穴 | [round1-cave-lit.png](round1-cave-lit.png) | 近处实体墙 `*` |
| 人工平台 | [round2-platform-fixed.png](round2-platform-fixed.png) | 水/岩浆源 `~`、流动箭头、半砖/门/楼梯 `+`、石 `*` |
| 上流气泡柱 | [round3-bubble-fixed.png](round3-bubble-fixed.png) | 气泡柱 `.` |
| 下流气泡柱 | [round3-down.png](round3-down.png) | 气泡柱 `x` |
| 自然海洋 | [round4-ocean.png](round4-ocean.png) | `~-2` 层全 `~` |
| 门/楼梯近景 | [round4-door.png](round4-door.png) | 水/平台对照 |
| 植被/树叶/火把 | [round5-garden.png](round5-garden.png) | 草/花/火把 `+`，树叶 `*` |
| 封闭房间 | [round6-sealed-room.png](round6-sealed-room.png) | `collect_item` 无路径，墙 `*` |

数据文件：`round*.json`。

## 修复记录

1. 楼梯 `VoxelShape.bounds()` 是整体包围盒，误判 `*`；改用 `isCollisionShapeFullBlock`。
2. 流体源 `getFlow()` 可能有向量，误画箭头；`fluid.isSource()` 优先 `~`。
3. `bubble_column` 作为 water source 被误判 `~`；按 `DRAG_DOWN` 输出 `.` / `x`。

## 自动夹带

- `dig_tunnel` 撞水/无地板/不可破坏/卡住失败时，`metrics.localTerrain` 自动包含 5×9×9。
- `collect_item` 无安全路径/卡住失败时，同样包含 `metrics.localTerrain`。
- 两处均在真实游戏返回中验证到完整地形数据。

## 构建

```text
Bridge jar SHA256:
3C755F738D9E0DE9FB4546F4D149AEA7E08B63DE307AB04BA12E3D9C123341D7

39/39 suites passed
tools selfcheck: 168/168
mcp   selfcheck: 168/168
```
