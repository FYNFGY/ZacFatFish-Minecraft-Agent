# Round 2 — 高空人工测试平台

## 场景

玩家 spectator 位于 `(-80.5, 200, -23.5)`，脚下平台 `y=199` 为 9×9 石头。

在同层 `y=200` 放置：

- `(-80,200,-24)` water source
- `(-82,200,-24)` lava source
- `(-78,200,-24)` oak_slab
- `(-78,200,-26)` oak_stairs
- `(-80,200,-26)` oak_door
- `(-82,200,-26)` short_grass

## 截图

![platform](round2-platform-fixed.png)

## 修复后 ASCII（`~0` 层）

```text
         
   ↑     
   ↑ + +  
 ↖↖↖*↗↗→→
←←←~*~→+ 
 ↙↙↙*↘↘→→
   ↓ ↓   
   ↓ ↓   
     ↓   
```

对应关系：

- `y=200` 是本层（~0）
- 水/岩浆源显示 `~`
- 周围流动水显示 `← ↖ ↗ → ↘ ↙ ↓` 等箭头
- 半砖、门、楼梯显示 `+`
- 周围石头显示 `*`
- `y=202/201` 两层为空，`y=199` 全为石头，`y=198` 为空
- 截图可见左上橙色岩浆、右下蓝色水、灰色石平台，与 ASCII 的流体/实体分布一致

## 发现并修复的 bug

1. ** stairs 被误判为 `*`**：`VoxelShape.bounds()` 对楼梯返回整格包围盒，现改为 `state.isCollisionShapeFullBlock(...)`。
2. **流体源被画成箭头**：源方块 `getFlow()` 仍可能有向量；现在 `fluid.isSource()` 优先返回 `~`。

## 自动夹带验证

在同一场景执行 `dig_tunnel`，路径撞到水：

```json
{"state":"failed","error":"water_risk","message":"water/lava at -80,200,-25"}
```

`job_status.result.metrics.localTerrain` 自动包含完整的 5×9×9 数据，证明 dig_tunnel 失败路径的自动夹带生效。
