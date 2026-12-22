# Round 3 — 气泡柱 / 垂直流

## 场景

- 上方气泡柱：`soul_sand` 在 y=199，水柱 y=200..205，`drag=false`
- 下方气泡柱：`magma_block` 在 y=199，水柱 y=200..205，`drag=true`
- 玩家 spectator 位于平台 y=200

## 上流 `.`

`y=202/201/200` 对应列出现 `.`：

```text
        ←
       ←.
        ←
```

对应截图：

![bubble-up](round3-bubble-fixed.png)

## 下流 `x`

magma 气泡柱列出现 `x`：

```text
--- y=202 ---
←x→    ←.
--- y=201 ---
←x→→→←←←.
--- y=200 ---
*x***~~+.
```

对应截图：

![bubble-down](round3-down.png)

## 发现的 bug

`bubble_column` 的流体是 water source，早期被 `fluid.isSource()` 显示成 `~`。
现已优先检查 `BubbleColumnBlock.DRAG_DOWN`：

- `false` → `.`
- `true` → `x`

真实游戏验证通过。

## 数据

- `round3-bubble-fixed.json`
- `round3-down.json`
