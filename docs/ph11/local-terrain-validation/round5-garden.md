# Round 5 — 植被 / 树叶 / 火把

## 场景

在 y=206 的石头平台上，y=207 放置：

- `oak_leaves` @ `(-80,207,-26)`
- `short_grass` @ `(-82,207,-26)`
- `tall_grass` @ `(-78,207,-26)`
- `oak_sapling` @ `(-82,207,-24)`
- `dandelion` @ `(-78,207,-24)`
- `torch` @ `(-80,207,-22)`

## ASCII `~0` 层

```text
         
         
   + * +  
         
   +   +  
         
     +    
         
         
```

对照：

- `short_grass` / `tall_grass` / `sapling` / `dandelion` / `torch` → `+`
- `oak_leaves` 有完整碰撞 → `*`
- 空位 → 空格

截图：

![garden](round5-garden.png)

数据：`round5-garden.json`。

截图中可见树叶方块、两侧草丛和地面火把/花，位置与 ASCII 的 `*` / `+` 对应。
