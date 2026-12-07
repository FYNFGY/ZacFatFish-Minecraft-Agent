# 2026-12-07 · Goal 16 轮修复记录

## 第 16 轮（收尾）

### 最终验证

- 快速套件：`39/39 suites passed`。
- `release/ZFF Bridge.jar` 与 PCL 实际安装 jar 的 SHA256 完全一致：

```text
04E65BC3349333244DC58F53DB0A4C300F2971B4CEB78FE3B5A93BEACD79EFF7
```

- `main` / `cli` / `tools` / `mcp` 四个分支均已提交并推送，工作树干净。

### 16 轮结果汇总

已修复并至少一次真机验证：

1. 残镐 / `tool_low` / `--force`：1 耐久镐、徒手石头均可 force 完成。
2. 快捷栏选择：`mine_block`、`place_block`、`dig_shaft` 结束恢复原槽。
3. `inventory_swap`：主背包槽 6 / 10 映射到正确菜单槽。
4. 容器：crafting table `container_open/move/close`，`verified=true`。
5. GUI 打开时 `walk`：自动关 GUI 并完成。
6. `path_to` 卡墙：自动清障，`cleared=1`、`done`。
7. `walk_to` 卡墙：暂停 watchdog 后清障，`cleared=1`、`done`。
8. `dig_shaft mode=up`：斜面 120 秒完成，块数/步数正常。
9. `branch_mine`：完整地面主巷 + 1 支巷完成。
10. `delete_item`：`run=0` 最少跑 3 格，掉落确认删除。
11. 工具统计：观察/任务轮询 internal 调用不再计数。
12. `place_block`：合法目标（离开玩家碰撞箱）通过。

### 仍属已知边界（不阻塞本目标）

- `dig_shaft up` 在斜面可能很慢，45 秒超时会被误判；需给足 timeout。
- `place_block` 不能把方块放到与玩家碰撞箱重叠的位置。
- furnace 实机未找到容器，只有 crafting table 实机。
- 具体地形/怪物仍可能让任务失败，属于环境边界。

## 第 15 轮

### `walk_to` 真正的“空气目标 + 中间墙”通过

先确认：

```text
307,40,-60 minecraft:cobblestone
307,40,-61 minecraft:air
```

从 `(307.7,40,-58.3)` 走到 `(307,40,-61)`：

```text
walk_to x=307 z=-61 range=0 allowBreak=true
=> state=done
   cleared=1
   ticks=12
   x=307.3, y=38.97, z=-60.7
```

根因：`MovementWatch` 3 秒没位移就会判 `movement_stuck`；清墙期间玩家本来就不动，
所以清除还没完成就被 watchdog 杀掉。

修复：

- `MovementWatch.pause()` / `resume()`；
- `WalkToJob` 开始清除障碍时暂停 watchdog；
- 清除完成/失败/取消时恢复；
- 没有活动移动任务时自动解除暂停。

### `place_block` 合法目标通过

目标 `(307,40,-60)` 离开玩家碰撞箱，点击支撑块 `(306,40,-60)` 的 east 面：

```text
place_block x=307 y=40 z=-60 face=east item=minecraft:cobblestone
=> done
   block=minecraft:cobblestone
   clicked=[306,40,-60]
   face=east
```

说明之前的“未确认”确实是目标贴着玩家身体，不是 `PlaceTask` 永远坏。

### 仍待

- 16 轮目标还差 1 轮。
- 最后收尾：检查三分支提交、测试、文档和构建产物。

## 第 14 轮

### `place_block` 失败原因：目标贴着玩家身体

`(307,40,-59)` 是空气、下方是石头，但玩家在 `(307.7,40,-58.3)`；
目标方块与玩家碰撞箱相邻/重叠。vanilla `useItemOn` 不能把方块放进玩家身体里，
所以 3 tick 后没有确认，报 `placement was not confirmed`。

这不是 `PlaceTask` 点击逻辑本身的问题；需要选**离开玩家碰撞箱**的目标格。

### 代码修正：放置前等待快捷栏同步

`PlaceTask` 现在在自动把方块从主背包 SWAP 到快捷栏后：

- 先返回，等待下一 tick；
- 检查快捷栏真的出现该物品；
- 最多等 20 tick，超时才失败；
- 避免和挖掘工具一样在服务端同步前就 `useItemOn`。

这部分已编译，但“离开玩家身体的合法目标”实机放置还没成功，
不能宣称已验证。

### 仍待

- 选合法目标重测 `place_block`。
- 真正的“空气目标 + 中间墙” walk_to。
- 16 轮目标还差 2 轮。

## 第 13 轮

### `walk_to` 正常空地不回归

目标选在空气格 `(307,40,-60)`：

```text
walk_to x=307 z=-60 range=0
=> state=done
   ticks=6
   x=307.3, y=39.77, z=-59.7
   cleared=0
```

说明新增的 pre-clear 逻辑没有破坏普通短距离行走。

### 新 bug：`place_block` 合法支撑也报未确认

目标 `(307,40,-59)` 上方为空气，下方 `(307,39,-59)` 是石头，背包有圆石：

```text
place_block x=307 y=40 z=-59 item=minecraft:cobblestone
=> failed / internal
   "placement was not confirmed by the client after 3 ticks"

place_block ... face=up
=> 同样失败
```

这是本轮发现的新问题；下一次先查是否与玩家距离/朝向/快捷栏取方块有关。

### 仍待

- 真正的“空气目标 + 中间墙” walk_to 场景（放置障碍本身还没成功）。
- `place_block` 未确认。
- 16 轮目标还差 3 轮。

## 第 12 轮

### `walk_to` 实测：先确认目标本身是否可站立

测试目标：

```text
walk_to x=309 z=-58
=> failed / movement_stuck
```

随后 `block_query`：

```text
309,40,-58 minecraft:stone
308,40,-58 minecraft:stone
```

目标格本身是石头，所以 `no_progress` 是正确结果，不是寻路 bug。
必须先选**空气格**作为目标，再用墙隔开测试。

### 代码改动

`WalkToJob` 新增 `blockingSolid`，并在启动和 watchdog 触发时尝试：

- 前方/前上方/头顶的实体阻挡；
- 排除空气、流体、不可破坏方块；
- 用 `BlockMiner(..., force=true)` 清掉后再走。

这一步的真实“空气目标 + 中间墙”测试留到下一轮，避免把
“目标在石头里”误判成算法卡死。

### 仍待

- 空气目标 + 中间墙的 walk_to 回归。
- furnace 容器实机。
- 16 轮目标还差 4 轮。

## 第 11 轮

### 真机：无镐徒手 force 挖石头

此时背包/快捷栏已经没有镐。目标 `(308,40,-59)` 是石头：

```text
mine_block positions=[[308,40,-59]] force=true
=> state=done
   blocksMined=1
   ticks=156
```

徒手石头需要约 150 tick，证明上一轮把空手 `maxTicks` 提到 220 生效；
不会在 105 tick 被错误判成 `no_progress`。

### 仍未改：脚下目标

`mine_block` 目标等于 `feet.below()` 时仍返回 `invalid_target`
（即使 force=true）；这是为了不站在支撑块上让 vanilla 破坏进度归零。
需要挖脚下时仍应使用 `dig_shaft`。

### 仍待

- 16 轮目标还差 5 轮。
- furnace 容器实机。
- 斜面上 dig_shaft 性能/超时提示。

## 第 10 轮

### `inventory_swap` 主背包槽真机

当前快捷栏 0 为空，主背包 invSlot=10 有 60 个圆石：

```text
inventory_swap fromSlot=10 hotbarSlot=0
=> menuSlot=10
   afterHotbar=minecraft:cobblestone x60
   afterFrom=air
```

再交换一次恢复：

```text
inventory_swap fromSlot=10 hotbarSlot=0
=> afterHotbar=air
   afterFrom=minecraft:cobblestone x60
```

证明 `fromSlot` 9..35 走主背包菜单槽映射，而不是只支持快捷栏。

### 其他确认

- `dig_shaft` y38 → y40，120 秒 timeout：`done`，`selectedSlot` 8 恢复。
- `branch_mine` 地表完整地面：`done`，4 blocks，1 branch。
- `container_move` crafting table：`verified=true, moved=64`。
- GUI 打开时 `walk`：自动关闭 GUI，`done`。

### 仍待

- 16 轮目标还差 6 轮。
- 更复杂的容器（furnace）实机。
- `mine_block` 脚下目标的 `invalid_target` 是否应被 force 覆盖。

## 第 9 轮

### `dig_shaft up` 在斜面完成

上一轮 45 秒超时不是逻辑死锁：同一位置把 timeout 提高到 120 秒后：

```text
dig_shaft level=40 mode=up force=true timeoutSeconds=120
=> state=done
   blocksMined=6
   steps=1
   player.y = 40
   selectedSlot = 8（开始时的 8 已恢复）
```

期间 `stuck=2, stuckMode=dig`，但最终仍完成。说明 `mode=up`
在斜面/混合地形是“慢但可完成”，45 秒只是超时太短。

记录：给 `dig_shaft` 留足 timeout；不要在 45 秒就判定算法卡死。

### 本轮结论

- `dig_shaft up` 开始地形 y38 → 目标 y40：done。
- 快捷栏恢复：开始 8，结束 8。
- 之后仍没有新的代码改动；回归证据补入文档。

## 第 8 轮

### `dig_shaft` 结束后恢复快捷栏

`DigJob` 记录开始时的 `selectedSlot`，在成功/失败/取消后恢复。

真机（地表 y=35，开始时 selectedSlot=8）：

```text
dig_shaft level=38 mode=up force=true
=> 中途 steps=1、mined=5
job_cancel
=> state=cancelled
get_state.selectedSlot = 8
```

选择没有被留在临时镐/方块槽；取消路径也恢复。

### 同一位置仍有一个 `dig_shaft up` 地形问题

取消前：

```text
state=running
steps=1, stuck=2, stuckMode=dig
lastProbe 307,39,-64 / 307,38,-65 / 306,38,-64 均为 stone
```

说明在“斜面/不规则地表”起步时仍可能只推进 1 步后卡住；
这个不是快捷栏恢复问题，下一轮继续用更平整的入口验证。

### 仍待

- 斜面起步的第 2 步目标/视线问题。
- `delete_item` 极端地形。
- 16 轮目标还差 8 轮。

## 第 7 轮

### `branch_mine` 在完整地面跑通

之前的失败是角色站在自己挖出的竖井边，正前方没有地板：
`drop ahead at 309,19,-36 (no floor)`，属于安全保护，不是鱼骨算法本身。

换到地表 y=35 后：

```text
branch_mine corridorLength=5 spacing=2 branchLength=3 branches=1 force=true
=> state=done
   blocksMined=4
   branchesDone=1
   steps=3
```

说明 `branch_mine` 能完成主巷 + 1 条支巷。

### 新 bug：`delete_item run=0` 原地丢，会被自动捡回

旧代码允许 `run=0`，丢完立刻 `finish`，但玩家还站在掉落物上，
下一 tick 就可能捡回，结果仍报 `deleted=true`。

修复：`DeleteItemJob` 的跑开距离最少 3 格（`clamp(run, 3, 12)`），
`run=0/1/2` 也会实际跑 3 格再校验。

真机：

```text
delete_item item=minecraft:oak_sapling run=0
=> state=done
   deleted=true
   count=3
   verifiedEmpty=true
   freeSlots 18 -> 19
```

### 仍待

- `dig_shaft` 结束后的快捷栏选择恢复。
- `delete_item` 极端地形下的跑开失败。
- 16 轮目标还差 9 轮。

## 第 6 轮

### 容器实机终于跑通

先 `scan_area filter=crafting_table radius=32` 找到 `(305,35,-62)`，
再用 `path_to (305,36,-61)` 走过去：

```text
path_to x=305 y=36 z=-61 range=2
=> done
   startDistance=31.63
   distanceLeft=0.75
   pathLength=26
   elapsedMs=9047
```

打开：

```text
container_open (305,35,-62)
=> CraftingMenu, containerId=1, slotCount=46
```

移动：

```text
container_move fromSlot=11 toSlot=0 mode=quick
=> verified=true
   moved=64
   changed slot 11 cobblestone x64 -> air
           slot 1  air -> cobblestone x64
```

注意：`quick` 是 shift 转移，实际落到首个可用格 `slot 1`，不是请求的 `slot 0`；
但 `verified=true`，物品确实移动了。

反向移回并关闭：

```text
container_move fromSlot=1 toSlot=11
=> verified=true, moved=64
container_close
=> wasOpen=true
```

### GUI 打开时走路由失败变通过

重新打开 crafting table 后直接：

```text
walk yaw=0 ticks=10
=> state=done
   ticks=10
   z: -60.44 -> -58.46
```

`get_state.screen.open` 从 `true` 变为 `false`，说明
`CombatUtil.closeGui()` 在 `WalkJob.start` 生效，不再出现 GUI 打开时
walk 全部 `no_progress`。

### 仍待

- `branch_mine` 需要换到完整地面重测。
- `delete_item` 捡回场景。
- `dig_shaft` 选择恢复。

## 第 5 轮

### 真机：`delete_item` 成功

```text
delete_item item=minecraft:dirt run=4
=> state=done
   deleted=true
   count=12
   sourceSlot=4
   hotbarSlot=8
   freeSlotsBefore=17
   freeSlotsAfter=18
   verifiedEmpty=true
```

这轮没有复现“丢下又被捡回”；`run=4` 在当前位置跑开后能删掉 12 个泥土。

### 真机：`branch_mine` 仍被地形卡住

```text
branch_mine corridorLength=4 spacing=2 branchLength=2 branches=1 force=true
=> state=failed
   error=blocked
   message="drop ahead at 309,19,-36 (no floor)"
   blocksMined=0
```

当前角色站在自己挖出的竖井/坑边，正前方没有地板；`BranchMineJob`
拒绝了这次挖掘。这是安全保护生效，但“在自然地形完整跑完鱼骨”仍没有证据。

### 容器实机暂时无法测

当前背包和周围 12 格内没有 crafting_table/chest/furnace，
`container_open` 没有目标可开；容器相关仍只有单元测试
（`container_move` 等待 80ms、`verified:true`）。

### 仍待

- 找到容器/熔炉后做真实装料。
- 在完整地面跑 `branch_mine`。
- `dig_shaft` 快捷栏选择恢复。

## 第 4 轮

### 真机定位：`quickestSlot` 把方块当镐子

失败详情现在带目标/工具：

```text
no progress after 106 ticks at 310, 19, -36
slot=1 tool=minecraft:diorite face=east maxTicks=105
```

玩家快捷栏 slot 1 是 4 个闪长岩方块。`force` 下找不到正确镐时，
`quickestSlot` 只看 `getDestroySpeed`，方块默认速度 1.0，于是把闪长岩
当成“最快工具”选中；方块挖石头约需 150 tick，超过 105 tick 上限，
最终 `no_progress`。

### 修复

- `Mining.quickestSlot` 跳过 `speed <= 1.0` 的方块物品；没有工具就徒手。
- `Mining.bestToolSlot` 的“尊重当前选择”也要求 `speed > 1.0`，不再把方块当工具。
- `fetchToolToHotbar` 同样跳过方块物品。

### 真机复测

```text
dig_shaft level=19 mode=up force=true
=> state=done
   blocksMined=9
   steps=2
```

从 `steps=0` → `steps=1`\) → 现在 **done / steps=2**。
这才是 `dig_shaft mode=up` 真正修复的证据。

### 仍待

- 容器/furnace 实机。
- `branch_mine`。
- `delete_item` 捡回。

## 第 3 轮

### 新发现：背包取镐是异步的

`BlockMiner` 发现快捷栏没有镐时，会发菜单 SWAP 把背包镐换进快捷栏，
但同一 tick 立刻 `bestToolSlot` 重新读背包——服务端还没同步，读到的仍是空，
于是错误地退化成徒手挖。徒手挖石头需要约 150 tick，旧上限 105 tick，
结果就是 `no_progress after 106 ticks`。

修复：

- 取镐后如果快捷栏仍未出现，返回 `WORKING` 等下一 tick 重试，最多 20 tick。
- 徒手/空手挖掘把 `maxTicks` 提高到至少 220，允许 force 徒手挖石头。

### 真机复测

```text
dig_shaft level=19 mode=up force=true
=> mined=5, steps=1
=> 仍 failed/no_progress after 106 ticks
```

比修复前（mined=2, steps=0）多爬了一步、多挖 3 格；但第二步仍在
`308,20` 之类的上方石块上卡住，说明还有目标选择/视线问题，未解决。

### 仍待

- 第三步目标选择/视线问题。
- 容器/furnace 实机。
- `branch_mine`。
- `delete_item` 捡回。

## 第 2 轮

### 真机复现：`path_to` 允许破障却不破障

场景：玩家在 1 格宽隧道里，正前方 1 格高的圆石墙（`(308,16,-36)`），
目标在墙后 `(306,16,-36)`。

```text
path_to x=306 y=16 z=-36 range=1
=> state=failed
   error=no_progress
   message="movement_stuck: path_to moved < 0.35 blocks for >3s
            at 309,16,-36 ..."
   metrics.pathing=true, active=true, hasPath=true, pathLength=4, pathIndex=1
```

同时 `block_query` 确认：

```text
(308,16,-36) minecraft:cobblestone, collision full cube
(308,17,-36) minecraft:air
```

即 Baritone 生成了路径，但 `PathJob` 只清理植物，不清理实体墙；
`allowBreak=true` 只改 Baritone 设置，而 Baritone 被刻意禁止挖方块，
于是永远卡在墙前。

### 修复

`PathJob` 新增 `blockingSolid`：

- 只在 `stuckTicks >= 6` 且 `allowBreak` 生效时触发。
- 按目标方向检查前、前上方、当前头顶。
- 排除空气/流体/无碰撞/不可破坏方块。
- 用 `BlockMiner(..., force=true)` 自己挖掉阻挡，再重启 Baritone 路径。

### 真机复测（新 jar）

在 1 格宽隧道放 1 格高圆石墙：

```text
path_to x=310 y=16 z=-36 range=1
=> state=done
   cleared=1
   clearing="308, 16, -36"
   elapsedMs=1865
```

`PathJob` 自己挖掉了墙并重新规划，不再 `no_progress`。

### 追加真机 bug：`dig_shaft mode=up` 第一步后卡死

```text
dig_shaft level=19 mode=up force=true
=> state=failed
   error=no_progress
   message="could not climb onto the step at 310,16,-36"
   blocksMined=1, steps=0
```

原因：step 不存在、需要先铺台阶时，旧代码只清 `step` 上方两格，
没有清**玩家当前所在列 y+2 的天花板**，跳跃被头顶方块压住。

已补：

```java
BlockPos ceiling = new BlockPos(feet.getX(), y + 2, feet.getZ());
if (!air) pending.add(ceiling);
```

修复后同一位置第一步已经能爬上去（steps=1），但第二步再次
`no_progress after 106 ticks`；这个剩余问题记录到第 3 轮继续查。



## 第 1 轮

### 已修

1. **残镐/`tool_low` 死锁**
   - `mine_block` / `batch` / `dig_shaft` / `dig_tunnel` / `branch_mine` 接受 `force`。
   - `force:true` 允许 1 耐久镐、允许徒手/错误工具挖；否则仍返回 `tool_low` / `wrong_tool`。
   - `BlockMiner` 的 held/selected 1-use 检查、valuable low 检查都可被 force 跳过。

2. **选镐被固定回 slot 1**
   - `Mining.bestToolSlot` 先尊重当前快捷栏选择；只有当前工具不可用时才自动找镐。
   - `MineExecutor` 记录并恢复玩家原来的快捷栏槽。
   - `place_block` 临时选择方块槽后恢复原选择，而不是停在 slot 1。

3. **`inventory_swap.fromSlot` 语义**
   - `fromSlot` 现在是**背包槽 0..35**：0..8 快捷栏、9..35 主背包。
   - 36..45 仍作为旧菜单槽兼容。
   - 返回值新增 `menuSlot`。

4. **容器异步**
   - `container_open/read/move/close`、`inventory_swap`、`hotbar`、`inventory_slots`
     在 LoopRuntime 里强制等待真实结果，不再 25 ms 提前返回 action envelope。

5. **GUI 打开时 walk/path 不走**
   - `WalkJob`、`WalkToJob`、`PathJob`、`PathOpenJob`、`TowerJob` 启动时关闭容器/GUI。
   - `walk/to` 的跳跃也加头顶碰撞检查。

6. **`delete_item` 捡回**
   - 到达跑开目标时也检查 hotbar 是否被重新捡起，捡回直接 `repicked`。

7. **统计**
   - ObservationCache 6 个自动感知调用 internal，不再计入 tool-usage。
   - v1 统计自动归档，新计数从 0 开始。

### 真机测试

环境：1.21.1 / NeoForge / Bridge 0.2.0，玩家 `DSHDeepSeek`。

**残镐 force：**

```text
force mine_block stone (307,15,-36)
=> state done, blocksMined 1, 12 ticks
```

**不带 force：**

```text
mine_block stone (305,15,-36)
=> state failed, error tool_low,
   "selected tool has 1 use(s) left; automatic mining stopped"
```

**inventory_swap：**

```text
fromSlot=6, hotbarSlot=0
=> menuSlot=42, afterHotbar=touhou_little_maid:smart_slab_init
```

第二次交换可恢复。证明 6 现在按背包槽解释，不再读到护甲槽。

**容器同步（单元）：**

```text
loop runtime: container_move 等待 80ms 后返回 verified:true
```

## 统计实测

旧 `tool-usage.json` 718.5 小时、29300 次；静置 3 秒仍 +14 次：

```text
+ get_state, query_env_info, scan_surface, reachable_synthese,
  inventory_slots, query_entities, chat_history, job_status
```

修复后这些 internal 调用不再计数；旧 v1 自动归档。
