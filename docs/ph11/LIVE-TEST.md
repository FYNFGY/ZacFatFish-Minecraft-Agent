# Ph11 — CLI Live Test Notes (Round 2)

> 真实 Minecraft 1.21.1 / NeoForge 环境。
> 测试方式：子代理通过 `D:\mc\.zff-test-client\ph11-probe.mjs` 直接走 Bridge RPC，
> 使用最新 `cli-view.mjs`；主代理观察输出。没有改 Java/MOD。

## 1. 环境

- 世界：`Nouveau monde`
- 玩家：`DSHDeepSeek`
- Bridge：`mcp-bridge 0.2.0`
- 测试启动器：client `java` provider + quickPlaySingleplayer
- 注意：测试时临时移出 `CustomSkinLoader`，测试结束后已恢复。

## 2. 初始状态

```json
{
  "pos": [-81.48, -40, -24.7],
  "dimension": "minecraft:overworld",
  "health": 15.17,
  "food": 16,
  "inventory": {"used": 32, "total": 36, "free": 4, "full": 0, "fullness": 0.89}
}
```

关键槽位：

```json
{"index":5,"id":"minecraft:stone_pickaxe","count":1,"durability":11}
{"index":6,"id":"minecraft:cobblestone","count":58}
{"index":7,"id":"minecraft:stone_pickaxe","count":1,"durability":1}
{"index":31,"id":"minecraft:flint_and_steel","count":1,"durability":64}
```

验证：

- `state` 是 15 个 `[key, number]` 二元组；
- 布尔值转 `0/1`；
- `inventory.slots` 只有 `index/id/count/durability`；
- `get_state` 只有一份 `inventory`；
- 没有 `name/maxStackSize/damage/componentPreview` 泄漏到普通槽位。

## 3. component_preview

扁平 `inventory_slots` 不含组件；`component_preview` 从 `get_state` 的 hotbar 详情补全后返回：

```json
{
  "index": 5,
  "scope": "player",
  "id": "minecraft:stone_pickaxe",
  "count": 1,
  "name": "Pioche en pierre",
  "maxStackSize": 1,
  "damage": 124,
  "maxDamage": 131,
  "hasComponents": true,
  "componentPreview": "{minecraft:damage=>124}"
}
```

耐久单独为纯数字：

```json
"durability": 7
```

## 4. 移动测试

目标 `(-80, -24)`：

```text
jobId: j-3-ea5d03
jobState: failed
before: (-81.48, -40, -24.7)
after:  (-81.3, -40, -24.01)
```

实际移动约 0.72 格，未到达目标；`walk_to` 返回失败。期间按默认 `allowBreak=true` 清理了路径，玩家拾取了：

- `minecraft:cobbled_deepslate`
- `minecraft:crafting_table`
- `tuff` 12 -> 13
- `selectedSlot` 8 -> 5
- 食物 16 -> 15
- 镐 5 耐久 11 -> 7

最终：

```json
{"pos":[-81.3,-40,-24.01],"used":34,"free":2,"fullness":0.94,"slot5Durability":7}
```

移动 result 只保留 `{state:"failed"}`，没有 inventory/entities；这是预期契约。
移动本身未按 `targetdistance` 判定（Bridge 阶段尚未实现），本次只验证 CLI result 投影。

## 5. 测试工具修正

子代理首次运行 walk 时，probe 的 RPC 解包错误：

```text
TypeError: Cannot read properties of undefined (reading 'jobId')
```

原因是 Bridge 的 job 工具把 `jobId/state/job` 放在顶层，不在 `result` 下。
probe 已修正为：

```js
if (j.jobId) return { ...j, result: j.job?.result ?? null }
return j.result ?? j
```

修正后 `walk` 正确拿到：

```json
{"jobId":"j-3-ea5d03","jobState":"failed"}
```

## 6. 遗留

- 当前 DSH 主进程仍可能加载旧的 plugin main；需要完全重启 DSH 才会让模型侧 `cli` 使用本文件描述的新 schema。
- 真实 `openness`、`scan_eye`、`look_at`、`drop_item`、`walk_to targetdistance` 仍属于 Bridge 阶段，CLI-FIRST 不假装实现。
- 测试启动器为 headful Java；正式验收仍建议用 PCL 正常启动，避免 CustomSkinLoader 的启动差异。

## 7. Bridge Round 1��openness / ore / walk��

�ѹ�������װ�� Ph11 �Ķ��� Bridge jar��

```text
SHA256 DC79563DB2CD55D81DD2EB5B1E2D400EF874909C2F113E74935A39BB48D83D03
size   528258
```

��ʵ����ʵ�� `get_state.player.openness`��

```text
pos (-81.48, -40, -24.7), skyLight=0
openness=0.0
```

��λ���Ƿ�տ󶴣�512 �������� 30 ���ڶ����з��飬���Ϊ 0 �������������ر�������һ����֤��
����ͬʱ��ɣ�

- `ore_log` ���غ�������գ�
- `walk_to` ���� `targetdistance`��Ĭ�� 0.5�������� `|y-targetY|<2` ֹͣ������
- jar �Ѱ�װ�� PCL ʵ�� mods�����Ժ� CustomSkinLoader �ѻָ���
