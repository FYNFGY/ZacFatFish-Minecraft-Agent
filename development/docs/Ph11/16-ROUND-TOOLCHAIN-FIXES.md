# ZFF MC 16 轮工具链修复记录

## A. 阻塞级

- `loops is not defined`
  - 补 `const loops = new Map()`
  - native `getLoop()` 恢复
- `value is not lossless JSON`
  - 所有插件工具和 native `zff__*` 返回值经过 `losslessJson()`
  - 删除 undefined / NaN / Infinity / 循环引用
- Harness / CLI 冲突
  - Harness 模式隐藏/拒绝 `cli`
  - 运行时事实明确要求改用 `zff__*`
- 桥接 `not_loaded`
  - native 工具调用前自动发现并 attach 唯一存活 Bridge
  - 离线自检跳过

## B. 动作可靠性

| 问题 | 修复 |
|---|---|
| tower 假完成 | 验证目标方块 ID、落地高度、最终上升距离 |
| craft 无工作台 | 搜索半径 8，4 格外自动走近 |
| craft 菜单没开 | 面向工作台并最多重试 2 次 |
| craft 手动放料无结果 | 清空网格后回退 recipe book |
| movement_stuck 误杀 | 全局 3 秒 watchdog 只监控直接移动 |
| batch 假放置 | 放置后读取目标方块 |
| batch out_of_reach | 逐点走近，80 tick 后记录该点失败 |
| dig_shaft up 放台阶 | 任意 BlockItem、faceBlock、3 次重试、验证 |
| collect below reach | 侧移 40 tick 再失败 |
| ghost_block | 第一次回退重试，第二次才失败 |
| tool_low | 先找健康备用工具 |
| branch_mine 走不动 | 不再依赖 horizontalCollision，40 tick 窗口 |
| branch_mine 地板缺失 | 自动搭一块地板 |
| invalid_target 脚下 | 自动侧移后再挖 |
| resync | 明确 scope=client / serverResync=false / requiresRelog=true |
| chatPush failed | 无显式 endpoint 时禁用，不再向死端口推送 |

## 验证

```text
39/39 suites passed
tools selfcheck: 168/168
mcp selfcheck: 168/168
```

Harness 原生工具真实调用：

- `zff__get_state` 不再报 loops
- `zff_status` 正常
- `zff__bridge_info` 正常
- 游戏进入 `Ph11 Cheats` 后直接 Bridge `get_state` 返回真实玩家

## 未完成 / 风险

- 当前 DSH 进程启动早于 lossless 提交，native JSON 报错仍需重启 DSH 后复查
- tower/craft/dig/branch/collect/batch 只做了编译和契约验证
- 游戏已关闭，新 Bridge jar 尚未重新加载验证
- 窗口自动化进入世界成功过一次，但重启游戏/PCL 自动化不稳定

## 最新构建

```text
Bridge jar SHA256:
CD0D269F59E4DB0B676B7F20CE38575B3FA2F5EB4F834586F1DFC192C9C44DAC
```

## 最新提交

```text
main   d2154e0  fix(bridge): mine under-foot target steps aside before failing
       0e95595  fix(bridge): branch mine hops stalled steps and bridges missing floor
       0a6c015  fix(bridge): batch walks to each target and reports per-op reach
       573dc5a  fix(bridge): disable chat/event push without an explicit endpoint
tools  96203a2
mcp    8c74ccc
```
