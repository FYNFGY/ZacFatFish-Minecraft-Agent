# Ph11 — 算法设计

## 1. 开阔度 `openness`

### 1.1 采样点

以玩家**眼睛位置**为中心，取一个边长 8 的立方体：

```text
x ∈ [eyeX - 4, eyeX + 4]
y ∈ [eyeY - 4, eyeY + 4]
z ∈ [eyeZ - 4, eyeZ + 4]
```

在立方体内按 1 格间隔取 8×8×8 个格点（每个轴 8 个采样坐标，不包含边界重复点），得到最多 512 个候选点。

```text
candidateCount <= 512
```

- 去掉与眼睛重合的零方向。
- 对方向向量归一化后去重。
- 实际方向数记为 `N`，`N <= 512`；分母使用 `N`，不是固定 512。

### 1.2 射线

从眼睛位置沿每个方向发射射线，长度 30 格。

```text
for each unique direction d:
  hit = firstBlockAlong(eye, d, maxDistance=30)
  if hit == null: open += 1
openness = round(open / N, 2)
```

### 1.3 遮挡定义

| 方块 | 是否遮挡 |
|---|---|
| 空气、洞穴空气 | 否 |
| 水 | **否** |
| 岩浆 | **是** |
| 其他实体方块 | 是 |
| 可穿过植物/火把等 | 否（按无碰撞处理） |
| 玻璃、树叶 | 是（实体方块） |

> 水不算遮挡、岩浆算遮挡是已确认要求。

### 1.4 实现建议

- 使用 DDA 体素遍历，避免 512 次完整 `BlockGetter` 扫描。
- 结果缓存键：`dimension + eyeBlockPos + 玩家是否移动`；缓存 250ms。
- `openness` 只依赖位置，不依赖 yaw/pitch。
- 计算放在客户端主线程时，单次预算目标 `< 5ms`；超过则改为异步刷新上一个缓存值。
- 单元测试使用固定假世界，验证：
  - 全空气 `openness=1`；
  - 全实心 `openness=0`；
  - 水包围仍为 1；
  - 岩浆包围为 0；
  - 分母为去重后的 N。

## 2. ASCII 图通用规则

### 2.1 符号分配

按方块注册 ID 排序，稳定分配：

1. 空气固定 `.`。
2. 其他方块取 ID path 首字母大写，例如：
   - `deepslate -> D`
   - `tuff -> T`
   - `iron_ore -> I`
   - `lava -> L`
   - `water -> W`
   - `sculk -> S`
   - `sculk_vein -> P`
3. 首字母冲突时追加数字：`D1`、`D2`……
4. 每个符号必须以字母开头；空气 `.` 是唯一例外。
5. `legend` 只列当前图实际出现的符号，格式：

```text
D=deepslate T=tuff I=iron . =air L=lava W=water S=sculk P=sculk_vein
```

### 2.2 地图方向

- `map[0]` 是最北/最上方一行。
- 行内从左到右为西 → 东。
- `origin` 固定为左上角世界坐标 `[x,z]`。
- `y` 为这一层的世界 Y。

### 2.3 单元格

- `query_layer`：一个字符（或 `D1` 这类多字符符号）对应一个方块。
- `scan_eye`：`symbol[distance]`，例如 `D[11]`；未命中用 `.`。

## 3. `query_layer`

输入：

```json
{ "y": -40 }
```

默认 `y = 玩家脚部 Y`。

输出：

```json
{
  "ok": 1,
  "y": -40,
  "origin": [-89, -29],
  "legend": "D=deepslate T=tuff I=iron . =air",
  "map": [
    "DDDDDD.......DD",
    "DDDDDT.......DD"
  ]
}
```

规则：

- 以玩家为中心取 16×16 的层（具体半径固定为 8，方便与 `origin` 对齐）。
- 只返回方块类型图，不返回坐标数组。
- 不返回 `pitHazards`；危险液体用 `scan_surface/connected`。

## 4. `scan_eye`

输入：

```json
{ "x": -60, "y": 50, "z": -62 }
```

流程：

1. 玩家先 `look_at` 目标方块中心。
2. 以视线中心为基准，在视平面上生成 8×8 正方形点阵。
3. 每个点转成世界方向，发射一条最长 30 格的射线。
4. 记录第一个命中的方块和欧氏距离。

输出：

```json
{
  "ok": 1,
  "y": -40,
  "origin": [-89, -29],
  "legend": "D=deepslate T=tuff I=iron . =air L=lava W=water",
  "map": [
    "D[11]I[12]...",
    "..."
  ]
}
```

规则：

- `map` 固定 8 行。
- 距离为整数欧氏距离。
- 未命中写 `.`。
- 同一格多个方块时只保留第一个命中的方块。
- `look_at` 只改变朝向，不移动玩家。

### 4.1 8×8 点阵生成

以玩家眼睛为原点，使用当前视线构造正交基：

```text
forward = normalize(target - eye)
right   = normalize(cross(forward, worldUp))
up      = normalize(cross(right, forward))
```

在视平面取 8×8 个偏移：

```text
u ∈ {-3.5, -2.5, ..., 3.5}
v ∈ {-3.5, -2.5, ..., 3.5}
direction = normalize(forward + u * right * angularStep + v * up * angularStep)
```

`angularStep` 建议对应约 5° 视场；最终以画面中心 8×8 点阵为准。

## 5. `look_at`

输入：

```json
{ "x": -60, "y": 50, "z": -62 }
```

计算：

```text
dx = targetX - eyeX
dy = targetY - eyeY
dz = targetZ - eyeZ
yaw   = atan2(-dx, dz) 转角度
pitch = atan2(-dy, sqrt(dx*dx + dz*dz)) 转角度
```

设置玩家 `yaw` / `pitch`，pitch 限制在 `[-90, 90]`。

自动调用时机：

- `mine_block` / `dig_*` / `branch_mine`
- `place_block`
- `use_block` / `use_item`
- 攻击/交互实体
- `walk` / `walk_to` 等非寻路直线移动前
- 容器交互前

不自动调用：

- `path_to` 等 Baritone 寻路；朝向交给寻路算法。

## 6. `walk_to` 到达判定

参数：

```text
targetdistance 默认 0.5
```

设玩家位置 `(x,y,z)`，目标 `(tx,ty,tz)`：

```text
horizontal = sqrt((x-tx)^2 + (z-tz)^2)
vertical   = abs(y-ty)
arrived = horizontal < targetdistance && vertical < 2
```

- 不要求全三维欧氏距离。
- 每 tick 检查一次。
- 3 秒内位移不足阈值：
  - 停止移动；
  - 返回 `success: 0`、`error: "no_progress"`；
  - 带最后位置与 `horizontal` 距离。

## 7. `drop_item`

参数：

```text
drop_item { relative: "~ ~ ~" }
```

坐标按 Minecraft 命令语义：

- `~` = 玩家当前位置；
- `~1` = 当前 +1；
- 绝对数字 = 世界坐标；
- 三个分量依次为 x、y、z；
- 不是视线方向。

流程：

1. 解析目标位置。
2. `look_at` 目标。
3. 触发丢弃。
4. 异步等待约 1 秒。
5. 检查掉落物实体/背包变化。

返回：

```json
{ "outcome": "dropped", "position": [12.5, 64, -3.2] }
```

或：

```json
{ "outcome": "cleared" }
```

- 如果物品被吸回/销毁，返回 `cleared`。
- 测试时必须用实际坐标检查落点，再校准相对参数。

## 8. `craft` 产物 index

合成完成后：

1. 记录合成前背包快照；
2. 执行合成；
3. 重新扫描背包；
4. 找到新增/变化的槽位；
5. 返回产物三元组。

单产物：

```json
{ "success": 1, "item": { "index": 12, "id": "minecraft:stone_pickaxe", "count": 1 } }
```

多产物：

```json
{ "success": 1, "items": [ { "index": 12, ... }, { "index": 13, ... } ] }
```

## 9. 掉落物 `infoTxt`

拾取事件发生时：

1. 找到物品进入的背包槽；
2. 生成 `index id count`；
3. 追加到 `infoTxt`；
4. 不把物品名写入。

例如：

```json
"infoTxt": ["12 minecraft:coal 3"]
```

## 10. `ore_log` 清空

- 返回当前条目后立即清空内存/持久化列表。
- 清空失败返回 `error`。
- 后续调用只返回新发现的矿，不重复旧条目。

## 11. 性能预算

| 功能 | 预算 |
|---|---|
| `openness` | 缓存命中 < 1ms；未命中 < 5ms |
| `query_layer` | 16×16 方块读取 < 3ms |
| `scan_eye` | 64 条射线 < 3ms |
| 容器结果整形 | < 1ms |
| 单次工具 JSON | 常规 < 4KB，容器/图不超过 16KB |

若超出，先降采样/缓存，不能把完整快照重新塞回结果。
