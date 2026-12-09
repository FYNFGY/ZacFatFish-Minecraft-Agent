# local_terrain 截图验证

## Round 1 — 洞穴 / Manual Cave

- 玩家：`(-80.5, -40, -23.3)`
- `skyLight=0`，`openness=0.0`
- `local_terrain`：`y=-40`，`origin=[-85,-28]`，`size=9`
- 截图：![cave](round1-cave-lit.png)
- 数据：`round1-cave.json`

洞穴内相机贴近墙面，画面只看到近处实体方块；ASCII 中 `*` 与周围空间一致，但该机位不足以目视验证全部 5 层。后续轮次需要开阔地表/人工测试平台。
