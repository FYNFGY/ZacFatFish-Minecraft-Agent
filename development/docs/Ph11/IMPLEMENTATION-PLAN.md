# Ph11 — 实现与验收计划

> **当前迭代先按 [CLI-FIRST.md](CLI-FIRST.md) 执行：只改 CLI/插件结果层，不构建或安装 Bridge jar。**
> 需要新原语/新扫描的项在 Phase B 才进入 Bridge/MOD。

## 1. 实施顺序

### Phase 0 — 契约冻结

- 冻结 [STATE-AND-SLOT.md](STATE-AND-SLOT.md) 和 [TOOL-CONTRACTS.md](TOOL-CONTRACTS.md)。
- 确认工具数量变化和删除/别名清单。
- 先写 contract tests，再改实现，避免边写边改 schema。

### Phase 1 — Bridge 标准化

主要文件：

```text
src/mod/mod-mdk/src/main/java/dev/mcp/bridge/GameState.java
src/mod/mod-mdk/src/main/java/dev/mcp/bridge/Tools.java
src/mod/mod-mdk/src/main/java/dev/mcp/bridge/Containers.java
src/mod/mod-mdk/src/main/java/dev/mcp/bridge/BridgeRuntime.java
```

工作项：

1. 新增统一 `SlotView` 序列化：
   - `index,id,count,durability?`
   - 删除旧 `containerSlot/playerInventory/active/maxStack/item/...`。
2. `GameState`：
   - `state` 改为二元组数组；
   - 只保留一份 `inventory`；
   - `observation.entities` 改为 `{id,life,position}`；
   - 删除重复的 `result.inventory` / `observation.inventory`。
3. `Tools.java`：
   - `get_state` 不再复制背包；
   - 移动类工具 result 不再挂 inventory/entities；
   - `place_block` / `container_move` 只返回 `success`；
   - 新工具 dispatch 入口。
4. `Containers.java`：
   - `container_open/read` 输出 `container_opened`；
   - 删除 `menuClass/containerId/title/slots`；
   - `container_move` 只返回 success；
   - `component_preview` / `container_preview`。
5. `BridgeRuntime`：
   - 拾取事件生成 `infoTxt` 三元组；
   - `ore_log` 读后清空；
   - 维护 openness 缓存位置。

### Phase 2 — 新状态算法

新增/修改：

```text
Openness.java（或 GameState 内部）
AsciiMap.java
ScanEye.java
Aim.java
DropItemJob.java
```

- Openness：8×8×8 格点、去重、30 格射线、水放行/岩浆遮挡、250ms 缓存。
- `query_layer`：16×16 ASCII 层图。
- `scan_eye`：8×8 视平面射线、`symbol[distance]`。
- `look_at`：统一朝向 helper，接入交互/直线移动。
- `drop_item`：Minecraft 相对坐标解析、异步 1s 检查。

### Phase 3 — 插件结果整形

主要文件：

```text
src/plugin/zff-mc/src/plugin/cli-view.mjs
src/plugin/zff-mc/src/plugin/main.mjs
src/plugin/zff-mc/src/client/cli-command.mjs
src/client/cli-command.mjs
```

- `buildPlayerView` / `buildCliView` 按工具白名单裁剪：
  - 删除 `inventory.slots` / `observation.entities` 的重复；
  - 容器槽统一三元组；
  - `componentPreview` 只在 preview 工具出现；
  - `path_to/walk_to/batch/walk` 不返回 inventory/entities。
- 新工具描述、schema、CLI 参数：
  - `targetdistance` 默认 0.5；
  - `drop_item` 的 `relative`；
  - `component_preview` 的 `index` / `scope`；
  - `scan_eye` 的坐标。
- 更新 `catalog.json` 与工具注册表。

### Phase 4 — 提示词与工具目录

更新：

```text
src/plugin/zff-mc/defaults/tools.md
src/plugin/zff-mc/defaults/rules.md
src/plugin/zff-mc/defaults/completion/tools.md
skills/zff-client/references/TOOL-CATALOG.md
skills/zff-client/references/TOOL-PROTOCOL.md
```

必须写清楚：

- `state` 二元组；
- `inventory.slots` 三元组 + durability；
- `container_opened` 只表示容器；
- 移动类 result 不含 inventory/entities；
- `component_preview` 用于查看名称/组件；
- `drop_item` 取代三个旧工具；
- `scan_surface/connected` 新语义；
- `infoTxt` 掉落行格式；
- 不设 timeout，轮询 `query_job_status`。

### Phase 5 — 测试、发布、安装

1. 单元测试 / contract tests。
2. `test/run-all.mjs` 39+ 套件。
3. tools/mcp selfcheck。
4. 三支同步：
   - `main` / `cli`
   - `tools`
   - `mcp`
5. `node scripts/build-release.mjs`。
6. profile 指向 `D:\mc\ZFF MC Agent Development\development\src\src\plugin\zff-mc`。
7. 完全重启 DSH，重新进入会话/点开始。

## 2. 工具目录变化

```text
-3  delete_item
-3  dump_junk
-3  drop_junk
+1  drop_item
+1  look_at
+1  component_preview
+1  scan_eye
```

`scan_surface` / `scan_connected` 保留两个名字，共用实现；`container_preview` 作为 `component_preview` 别名。

实现时必须同步更新：

- `src/plugin/zff-mc/src/tool-core/tools/catalog.json`
- `tools.mjs` / 注册表
- `selfcheck.mjs`
- `TOOL-CATALOG.md`
- `release.manifest` / `TOOL_COUNT`
- 所有数量断言（当前 132）

## 3. 测试矩阵

### 3.1 State / Inventory

- [ ] `state` 是 `[key, number]` 数组，无字符串/布尔值。
- [ ] 布尔字段全部 `1/0`。
- [ ] `state` 有 `openness`，范围 0..1。
- [ ] `get_state` 只有一份 `inventory`。
- [ ] `inventory.slots` 只有 `index/id/count/durability?`。
- [ ] 有耐久物品有 `durability` 纯数字。
- [ ] 无物品名/组件/菜单字段。
- [ ] `inventory.full` 是 `1/0`，`fullness` 正确。

### 3.2 Entities / infoTxt

- [ ] `entities` 元素只有 `id/life/position`。
- [ ] `position` 是三个数字。
- [ ] 拾取掉落物后 `infoTxt` 出现 `index id count`。
- [ ] 无掉落物时不生成空行。

### 3.3 Tool results

- [ ] `craft` 只返回 success + item/items。
- [ ] `place_block` 只返回 success。
- [ ] `container_move` 只返回 success。
- [ ] `path_to/walk_to/batch/walk` 不返回 inventory/entities。
- [ ] `get_state` 无重复 inventory。
- [ ] `inventory_slots` 只返回 playerInventory。
- [ ] `container_open/read` 只返回 container_opened，不含 title/menuClass/containerId/slots。
- [ ] `component_preview` 需要 index；返回完整组件。
- [ ] `componentPreview` 不出现在普通槽位里。

### 3.4 Algorithms

- [ ] Openness 全空气 = 1。
- [ ] 全实心 = 0。
- [ ] 水包围仍 = 1；岩浆包围 = 0。
- [ ] 方向去重后分母为 N，不是死写 512。
- [ ] `query_layer` 图例/符号冲突/空气 `.`。
- [ ] `scan_eye` 8 行、`symbol[distance]`、未命中 `.`。
- [ ] `scan_surface/connected` 无参数只返回 types；有 block 返回 positions + pitHazards。
- [ ] `ore_log` 读取后清空。
- [ ] `drop_item` 相对坐标与 MC `~` 语义一致；1s 后返回 dropped/cleared。
- [ ] `walk_to targetdistance` 默认 0.5；xz 与 |dy| 判定正确。
- [ ] `walk_to` 3 秒停滞打断并报告。
- [ ] `look_at` 自动用于挖掘/放置/交互/直线移动，不覆盖寻路。

### 3.5 Contract / Size

- [ ] 每个工具的 result 不得出现禁止字段。
- [ ] 单次普通响应 < 4KB。
- [ ] 容器/ASCII 响应 < 16KB。
- [ ] 无 `stateSnapshot` / `scanSurface` / `reachability` / `componentPreview` 泄漏到普通槽位。
- [ ] 所有工具调用无 timeout；`query_job_status` 可轮询。

### 3.6 Branch / install

- [ ] main/cli、tools、mcp 三支代码一致（相关文件 hash 相同）。
- [ ] tools selfcheck 全绿。
- [ ] mcp selfcheck 全绿。
- [ ] release 构建成功。
- [ ] profile 指向 tools 插件。
- [ ] 重启 DSH 后 `cli status` / `get_state` 返回新 schema。

## 4. 风险

| 风险 | 处理 |
|---|---|
| openness 512 射线卡主线程 | DDA + 250ms 缓存 + 异步刷新 |
| `state` 二元组改变破坏旧客户端 | 版本检查 + 所有调用方同一批更新 |
| 容器 index 语义混淆 | 明确 `container_opened` 索引 + `scope` |
| 工具数量断言/selfcheck 失败 | 与 catalog/selfcheck 同批修改 |
| 旧工具删除导致提示词失效 | 全量搜 `delete_item/dump_junk/drop_junk` |
| 两套 inventory 再次重复 | contract test 禁止 result/observation inventory |
| 字符图符号冲突 | 稳定映射 + `D1/D2` + 图例测试 |
| `drop_item` 相对坐标落点错误 | 真实位置测试并用 `walk_to` 校准 |

## 5. 验收命令

```powershell
node test\run-all.mjs
node src\plugin\zff-mc\selfcheck.mjs
node ..\zff-tools\src\plugin\zff-mc\selfcheck.mjs
node scripts\build-release.mjs
```

游戏内验收：

```text
cli {command:"get_state"}
cli {command:"inventory_slots"}
cli {command:"container_open ..."}
cli {command:"component_preview index=11"}
cli {command:"scan_eye x=... y=... z=..."}
cli {command:"query_layer y=-40"}
cli {command:"drop_item ~ ~ ~"}
```

## 6. 完成标准

1. 所有 contract tests 通过。
2. 39+ suites 全绿，tools/mcp selfcheck 全绿。
3. 三支同步并推送。
4. release 重建。
5. tools 插件安装，DSH 完全重启。
6. 游戏内一次完整流程：
   - 打开熔炉；
   - 查看 `container_opened`；
   - `component_preview` 查一个槽；
   - `scan_eye`；
   - `query_layer`；
   - `walk_to --targetdistance 0.5`；
   - `drop_item ~ ~ ~`；
   - `get_state` 确认一份 inventory + openness。
