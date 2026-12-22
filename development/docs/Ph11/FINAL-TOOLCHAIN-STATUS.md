# ZFF MC 工具链修复最终状态（Round 24）

## 代码层

### A. 阻塞

- `loops is not defined`：补 `const loops = new Map()`，native `getLoop()` 恢复
- lossless JSON：所有插件工具和 native `zff__*` 返回值经过 `losslessJson()`
- Harness / CLI：Harness 模式隐藏并拒绝 `cli`，运行时事实要求改用 `zff__*`
- 桥接 `not_loaded`：native 工具调用前自动发现并 attach 唯一存活 Bridge

### B. 动作可靠性

- tower：验证方块 ID、落地高度、最终 rise，不再假完成
- craft：搜索半径 8、4 格外走近、菜单重试、手动放料失败回退 recipe book
- MovementWatch：只监控直接移动，path/collect/tower 使用各自 watchdog
- batch：逐点走近，80 tick 后才记录该点 `out_of_reach`；放置后读取验证
- dig_shaft up：任意 BlockItem、faceBlock、3 次重试、放置前走近、过期台阶重规划、换方向重试
- collect_item/drops：脚下目标先侧移 40 tick
- ghost_block：第一次回退重试，第二次才失败
- tool_low：先找健康备用工具
- branch_mine：位移停滞时跳跃；前方无地板时自动搭一块
- invalid_target 脚下：自动侧移后挖
- resync：`scope=client` / `serverResync=false` / `requiresRelog=true`
- chatPush：无显式 endpoint 时禁用，`failed=0`

## 真机已验证（Bridge 0.2.0）

| 场景 | 结果 |
|---|---|
| 世界加载 | ✅ |
| chatPush disabled | ✅ `status=disabled_no_push_url`, failed=0 |
| mine_block 脚下 | ✅ 自动侧移后 successful |
| tower 1 格 | ✅ `placed=1, rise=1.0` |
| craft oak_planks×4 | ✅ `made=4` |
| batch 2 放置点 | ✅ `verifiedOk=2, failed=0` |
| resync | ✅ 新字段完整返回 |

## 真机未闭环

- `dig_shaft up`：
  - ✅ 能搭台阶
  - ✅ 能挖 6 格、爬 1 步
  - ❌ 复杂洞穴第二步 `walkUp` 仍失败
  - 已增加“换方向重试”，未在 D223 jar 上复测
- `branch_mine`：未真机复测
- `collect_item`：真实掉落物未成功构造
- DSH native `zff__get_state`：当前 DSH 进程早于 lossless 提交，需重启后确认
- `path_to`、`collect_drops`、`tool_low`、`ghost_block`：代码/单测覆盖，未逐项真机复测

## 构建

```text
Bridge jar（最新已构建）:
D22398E539AF4BD61F776C8AC90988A70E9455D6B3BC8F238EA3C94B486794C8
```

## 测试

```text
39/39 suites passed
tools selfcheck: 168/168
mcp selfcheck: 168/168
```

## 提交

```text
main   e96706f  fix(bridge): retry dig-up staircase in another direction
       c704d33  fix(bridge): replan dig-up step when the player falls
       cfeaa27  fix(bridge): walk closer before placing a dig-up step
       0bfc044  test(ph11): real tower, craft, mine, batch, resync evidence
       573dc5a  fix(bridge): disable chat/event push without an explicit endpoint
tools  4462087
mcp    c0be231
```

## 复现下一步

1. 完全重启 DSH
2. 重启 Minecraft 并进入任意可用世界
3. 调用：
   ```text
   zff__get_state
   zff__bridge_info
   dig_shaft level=<当前Y+4> mode=up
   branch_mine ...
   ```
4. 若 `zff__get_state` 仍报 lossless，说明 DSH 仍加载旧插件；若 dig 仍失败，记录具体 `could not climb onto` 坐标。
