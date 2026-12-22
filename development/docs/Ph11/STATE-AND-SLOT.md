# Ph11 — State、背包槽与实体契约

## 1. 总原则

一次工具响应由三部分构成：

```json
{
  "state": [ /* 数值属性二元组 */ ],
  "inventory": { /* 唯一一份背包 */ },
  "result": { /* 该工具自己的结果 */ }
}
```

- `state` 不重复背包槽。
- `inventory` 只在响应顶层出现一次；`result`、`observation` 都不能再复制一份。
- `result` 的字段按工具白名单裁剪。
- 非必要字段不返回；布尔值用 `1/0`。

## 2. `state` 格式

`state` 是“属性名 + 数字”的二元组数组：

```json
"state": [
  ["health", 15.17],
  ["maxHealth", 20],
  ["food", 16],
  ["saturation", 0],
  ["air", 300],
  ["maxAir", 300],
  ["x", -81.48],
  ["y", -40],
  ["z", -24.7],
  ["selectedSlot", 8],
  ["alive", 1],
  ["onGround", 1],
  ["inWater", 0],
  ["underWater", 0],
  ["sleeping", 0],
  ["openness", 0.34]
]
```

规则：

- 所有值必须是数字；布尔值改成 `1/0`。
- 浮点数最多保留 2 位小数。
- `dimension` 不是数字，单独返回：

```json
"dimension": "minecraft:overworld"
```

- `state` 不再包含 `inventory`、`entities`、方块扫描结果等嵌套对象。
- 玩家死亡时仍然返回 `alive: 0`，其余字段尽量保留最后一次已知值。

## 3. `openness`

`openness` 是 `state` 的一条字段，范围 `[0, 1]`：

```text
openness = 未命中方块的射线数 / 参与采样的方向数
```

完整算法见 [ALGORITHMS.md](ALGORITHMS.md#1-开阔度-openness)。

## 4. `inventory` 唯一格式

```json
"inventory": {
  "used": 31,
  "total": 36,
  "free": 5,
  "full": 0,
  "fullness": 0.86,
  "slots": [
    { "index": 0, "id": "minecraft:stone_pickaxe", "count": 1, "durability": 1 },
    { "index": 2, "id": "minecraft:cobblestone", "count": 64 }
  ]
}
```

规则：

- `full` 用 `1/0`。
- `fullness` 为 `used / total`，最多 2 位小数。
- `slots` 只包含非空槽位。
- 槽位索引 `index` 是玩家背包槽 `0..35`。
- 槽位顺序按 `index` 升序。

### 4.1 槽位三元组

所有 `inventory.slots` 元素统一为：

```json
{ "index": 22, "id": "minecraft:stone_pickaxe", "count": 1 }
```

有耐久时追加一个**纯数字**：

```json
{ "index": 22, "id": "minecraft:stone_pickaxe", "count": 1, "durability": 1 }
```

- `durability` 是剩余耐久，不是 damage，也不是对象。
- 只对 `maxDamage > 0` 的物品返回。
- 不返回 `name`、`maxStackSize`、`damage`、`maxDamage`、`hasComponents`、`componentPreview`、`containerSlot`、`playerInventory`、`active`、`maxStack`。
- 需要这些信息时调用 `component_preview { index }`。

### 4.2 “所有 inventory.slots 字段”的适用范围

以下位置都必须使用上述三元组：

- `get_state` 的 `inventory.slots`
- `inventory_slots` 的 `result.playerInventory`
- `container_open` / `container_read` 的 `result.container_opened`
- 其他任何返回 `inventory.slots` / `slots` 的工具

不允许某个工具返回旧式：

```json
{
  "containerSlot": 28,
  "playerInventory": true,
  "active": true,
  "maxStack": 9999,
  "item": { "id": "...", "count": 1, "name": "...", "componentPreview": "..." }
}
```

## 5. 容器槽位格式

`container_open` / `container_read` 只返回当前打开的容器槽，不返回玩家背包：

```json
"result": {
  "slotCount": 39,
  "carried": { "id": "minecraft:air", "count": 0 },
  "container_opened": [
    { "index": 0, "id": "minecraft:raw_iron", "count": 6 },
    { "index": 2, "id": "minecraft:iron_ingot", "count": 1 }
  ],
  "truncated": 0
}
```

- 不返回 `menuClass`。
- 不返回 `containerId`。
- 不返回 `title`。
- 不返回 `slots`；字段名固定为 `container_opened`。
- `index` 是容器菜单索引，不是玩家背包索引。
- `carried` 保留 `{id,count}`，因为它是光标物品，不属于任何槽。
- `truncated` 用 `1/0`。
- 需要玩家背包时单独 `get_state` 或 `inventory_slots`。

## 6. `get_state` 去重

`get_state` 只能有一份背包：

```json
{
  "state": [ ... ],
  "dimension": "minecraft:overworld",
  "inventory": { "used": 31, "total": 36, "free": 5, "full": 0, "fullness": 0.86, "slots": [ ... ] }
}
```

禁止：

```json
{
  "inventory": {},
  "result": { "inventory": {} },
  "observation": { "inventory": {} }
}
```

`observation` 若存在，只能包含：

```json
"observation": {
  "entities": [ ... ]
}
```

## 7. `observation.entities`

实体统一为三元组：

```json
"entities": [
  { "id": "minecraft:zombie", "life": 20, "position": [12.5, 64, -3.2] },
  { "id": "minecraft:cow", "life": 10, "position": [8, 63, 2] }
]
```

- `id`：实体 ID。
- `life`：当前生命值。
- `position`：`[x,y,z]` 数字数组。
- 不返回自定义名、装备、AI 目标、碰撞箱等。

## 8. `infoTxt` 掉落物行

玩家拾取掉落物时，`infoTxt` 增加一行：

```text
index id count
```

例如：

```json
"infoTxt": [
  "12 minecraft:coal 3"
]
```

- `index`：拾取后物品所在背包槽 `0..35`。
- `id`：物品 ID。
- `count`：这次拾取到的数量。
- 一行只描述一个拾取事件；同一 tick 多件物品可分多行。
- 只用于掉落物拾取提示，不改变 `inventory.slots` 结构。

## 9. 与工具结果的关系

- `state` / `inventory` 是“公共状态”，每个工具都可能带。
- `result` 是“工具自己的东西”，由 [TOOL-CONTRACTS.md](TOOL-CONTRACTS.md) 定义。
- 移动类工具的 `result` 不得复制 `inventory.slots` 或 `observation.entities`。
- 普通槽位的详情必须通过 `component_preview` 获取，不得在槽位里携带。

## 10. 数值/字符压缩规则

- 布尔值：`true -> 1`，`false -> 0`。
- 坐标/血量/饥饿：保留 2 位小数。
- 距离：保留 1 位小数。
- 枚举状态（`state`、`outcome`）：保留短字符串。
- 空对象/空数组不返回。
- 所有数组去重，槽位按 `index` 升序。
