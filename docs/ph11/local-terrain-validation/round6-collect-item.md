# Round 6 — collect_item 卡住自动夹带

## 场景

在花园层旁边建一个封闭石头房间：

```text
/fill -79 206 -26 -77 208 -24 minecraft:stone
/fill -78 207 -25 -78 207 -25 minecraft:air
/summon minecraft:item -78 207 -25 {Item:{id:"minecraft:diamond",Count:1b},PickupDelay:32767}
```

玩家在房间外：

```text
(-80.5, 207, -23.5)
```

截图：

![sealed room](round6-sealed-room.png)

## collect_item 失败

```text
collect_item item_id=minecraft:diamond radius=8
```

结果：

```json
{
  "state": "failed",
  "error": "no_path",
  "message": "collect_item found no safe route to -78, 207, -25 (path blocked after 31 ticks)"
}
```

`metrics.localTerrain` 自动包含 5×9×9 数据：

- 封闭房间墙：`*`
- 房间内空气：空格
- 外面的草/花：`+`
- 下方水/气泡列：箭头、`.`、`x`

这验证了 `collect_item` 卡住返回时自动夹带 `localTerrain`。
