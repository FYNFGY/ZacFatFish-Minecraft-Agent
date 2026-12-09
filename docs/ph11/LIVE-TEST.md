# Ph11 — CLI / Bridge Live Test Notes

真实环境：Minecraft 1.21.1 / NeoForge / ZFF Bridge 0.2.0。

## 1. CLI view（Round 2）

玩家位置：

```text
(-81.48, -40, -24.7)
health=15.17 food=16
inventory used=32/36 free=4 full=0 fullness=0.89
```

验证：

- `state` 是 `[key, number]` 数组
- 布尔值为 `1/0`
- `inventory.slots` 只有 `index/id/count/durability`
- `get_state` 只有一份 inventory
- `component_preview index=5` 返回名称、damage、maxDamage、componentPreview

示例槽位：

```json
{"index":5,"id":"minecraft:stone_pickaxe","count":1,"durability":11}
{"index":31,"id":"minecraft:flint_and_steel","count":1,"durability":64}
```

## 2. 移动测试

命令：

```text
walk -80 -24
```

结果：

```text
jobId: j-3-ea5d03
jobState: failed
before: (-81.48, -40, -24.7)
after:  (-81.3, -40, -24.01)
```

移动约 0.72 格，未到达；`walk_to` 返回失败。期间拾取了 cobbled_deepslate、crafting_table，tuff 12→13，食物 16→15，镐 5 耐久 11→7。

CLI 的移动 result 只保留状态，不含 inventory/entities。

## 3. openness 实测

Bridge jar：

```text
SHA256 DC79563DB2CD55D81DD2EB5B1E2D400EF874909C2F113E74935A39BB48D83D03
size   528258
```

矿洞 `(-81.48,-40,-24.7)`、`skyLight=0`：

```text
openness=0.0
```

封闭矿洞中 512 个方向都在 30 格内撞墙，结果 0 属合理；地表仍未验证。

## 4. scan_eye / look_at / merged scan（Round 10）

子代理真实运行 5 条命令，全部 exit 0：

### look_at

```text
look -81 -40 -20
ok=true yaw=-5.84 pitch=18.93 target=[-81,-40,-20]
```

数学核对通过：dx=+0.48 dz=+4.70 → yaw≈-5.83°；eye y=-38.38，dy=-1.62 → pitch≈18.93°。

### scan_eye

```text
ok=true
y=-40
origin=[-81,-20]
legend=".=air T=tuff F=furnace D=deepslate_iron_ore D2=deepslate"
map=8 rows × 8 cols, cells like "T[2]"
```

观察：

- 格式、8×8、distance 均成立
- 没有 air 单元格（射线都命中近处方块）
- 出现了 24 个 `F`（furnace）单元格，但 block 过滤只找到 1 个真实 furnace；这不是 24 个 furnace 方块，而是 24 条射线都命中了同一个近距离 furnace
- scan_surface 同区域有 sculk，但 scan_eye 没出现 sculk；方向不同可能正常

### merged scan_surface

```text
ok=true
types=[deepslate, deepslate_iron_ore, tuff, furnace, sculk]
pitHazards.lava=[]
pitHazards.water=[]
raw bytes=221
```

`types` 和 `pitHazards` 都存在，响应很小，没有旧 `pits` 大数组。

### 状态稳定性

第二次 `state` 与第一次逐字段一致，位置和耐久无漂移。

### cheats 世界：地表 openness 与 pitHazards

为了让 `/tp` 生效，复制原世界并修改 `level.dat`：

```text
allowCommands=1
LevelName="Ph11 Cheats"
```

真实结果：

```text
/gamemode spectator
/tp -81 200 -24
```

玩家到 y=200：

```json
{"y":200.0,"openness":1.0,"skyLight":15,"gameMode":"spectator"}
```

地表 openness 为 1.0，验证通过。

随后在 y=199 放置：

```text
/setblock -78 199 -24 minecraft:lava
/setblock -84 199 -24 minecraft:water
```

`scan_surface radius=8` 返回：

```text
lava  = [[-78,198,-24],[-78,199,-24]]
water = [[-85,196..199,-24],[-84,196..199,-25], ...]
```

`pitHazards` 不再为空，且能识别本地体积内新放置的流体。

### local_terrain 实测

真实调用：

```text
local_terrain
```

返回：

```json
{
  "y": -40,
  "offsets": [2,1,0,-1,-2],
  "origin": [-85,-28],
  "size": 9,
  "layers": [ "5×9 行" ]
}
```

在附近放置：

```text
/setblock -80 -40 -22 minecraft:water
/setblock -79 -40 -21 minecraft:lava
/setblock -78 -40 -24 minecraft:oak_slab
```

`y=-40` 层出现：

```text
***  **+  # 半砖 +
*** *~*** # 流体 ~
*** **~** # 流体 ~
```

证明空气/实体/可穿过非完整方块/不流动流体四类字符生效。流动箭头需要水流真正铺开时才能观察到。



### drop_item 修复后实测

旧实现用 `player.drop(stack.copy(), false)`，job 报 `cleared` 但槽位仍是 58 个 cobblestone，是假成功。

改为服务端同步流程后：

```text
SWAP 把源槽移入空快捷栏 -> selectSlot -> player.drop(true)
-> 等 20 tick -> 检查快捷栏为空 -> 查附近 ItemEntity
```

实测：

```text
jobId=j-1-92ecb8
state=done
item=minecraft:cobblestone
count=58
outcome=dropped
position=[-79.27,-44,-24.66]
```

随后背包 used 32→31，cobblestone 从槽位消失；SWAP 会让源槽暂时变成目标快捷栏原物品，这是预期副作用。

### 源槽恢复 / component_preview 复测

修复后再测：

```text
component_preview index=10
{"id":"minecraft:gravel","count":16,"name":"Gravier","index":10,"scope":"player"}

drop_item slot=6
{"outcome":"dropped","sourceSlot":6,"hotbarSlot":8,"position":[-79.2,-44,-24.76]}
```

丢弃后：

```text
slot 6: air
slot 8: andesite x51（恢复原快捷栏物品）
```

源槽恢复逻辑生效。

### infoTxt 拾取测试（已通过）

在 cheats 世界内召唤并自动拾取：

```text
/summon minecraft:item ~ ~ ~ {Item:{id:"minecraft:emerald",Count:1b}}
```

背包从 1 个变成 2 个：

```json
{"invSlot":3,"id":"minecraft:emerald","count":2}
```

随后 `get_state.infoTxt` 返回：

```json
["3 minecraft:emerald 1"]
```

证明拾取三元组 `index id delta` 已在真实游戏生效。

早期一次为空，是因为测试前没有先建立背包基线；修正后的快照 fallback 在建立基线后通过。



真实调用：

```text
walk_to x=-81.48 z=-24.7 targetdistance=2 force=true
```

结果：

```json
{"state":"done","result":{"x":-81.48,"y":-40,"z":-24.7,"distance":0,"ticks":0}}
```

在距离已小于 2 格时立即 done，没有移动。另一次目标点被安全判定拒绝：

```text
deep_drop_risk: deep drop (>4 blocks) below -81,-40,-26
```

说明 `walk_to` 的入口安全判定仍生效。

## 5. 测试工具修正

probe 首次 walk 报：

```text
TypeError: Cannot read properties of undefined (reading 'jobId')
```

原因是 Bridge job 工具把 jobId 放在顶层，不在 result。probe 已修正：

```js
if (j.jobId) return { ...j, result: j.job?.result ?? null }
return j.result ?? j
```

## 6. 遗留

- DSH 已重启；当前会话处于 standard mode，未启动 ZFF 插件，真实模型 CLI 仍需切到 ZFF MC 模式并点 ▶。
- 测试使用 headful Java + 临时移出 CustomSkinLoader；测试后已恢复。
- `drop_item` 已在测试世界真实丢弃并验证，源槽恢复也已复测。
- `component_preview` 已通过 Bridge 直接工具验证 index=10。
- `scan_eye` 的 24 个 furnace 符号是 24 条射线命中同一个 furnace，不是 24 个方块。
- cheats 世界已验证地表 `openness=1.0` 和本地 `pitHazards` 非空。
- `infoTxt` 拾取已真实验证：`["3 minecraft:emerald 1"]`。
