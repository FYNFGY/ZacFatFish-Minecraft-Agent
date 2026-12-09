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
- 出现了 24 个 `F`（furnace）单元格，y=-40 处较可疑，下一轮需检查是实际结构还是扫描/图例问题
- scan_surface 同区域有 sculk，但 scan_eye 没出现 sculk；方向不同可能正常，也需复核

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

- 当前 DSH 主进程仍可能加载旧插件；需要完全重启 DSH。
- 测试使用 headful Java + 临时移出 CustomSkinLoader；测试后已恢复。
- `drop_item` 未做真实整组丢弃测试，避免测试时丢失整组物资。
- `scan_eye` 的 furnace/sculk 差异待复核。
- `openness` 地表值、scan merge 危险液体非空场景待验证。
