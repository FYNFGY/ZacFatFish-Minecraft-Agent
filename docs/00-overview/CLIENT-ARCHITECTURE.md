# ZFF MC 客户端架构（2026-11 重构）

## 目标

AI 玩家不再按“调用一个工具、等模型再调一个工具”的旧式链路工作，而是：

```text
执行 action
  → 观察环境（默认观察包 + 工具结果）
  → LLM 思考/记忆/决策
  → 执行下一个 action
```

每次工具调用的语义固定为 **execute → observe → decide**。只有 `wait_event` 允许阻塞。

## 分层

```text
DSH 插件（本仓库 src/plugin/zff-mc）
├─ loop/                 新的执行循环
│  ├─ observation.mjs    后台感知缓存（不阻塞工具返回）
│  ├─ task-pool.mjs      任务对象/取消/挂起/恢复
│  ├─ loop-runtime.mjs   一次 session 的循环
│  ├─ script-runner.mjs  受限 JS 事务脚本
│  └─ session-memory.mjs 插件 session 记忆
├─ root-tools/           11 个 root 工具（wait_event/task_*/run_script/memory_*）
├─ tool-core/tools/      132 个游戏原语
│  ├─ minecraft/
│  │  ├─ action/{combat,survival,pathing}
│  │  ├─ perception/{environment,self}
│  │  └─ base
│  ├─ create/{action,perception}
│  ├─ jei/perception
│  └─ transaction
└─ plugin/main.mjs       注册 zff__*、注入提示词/记忆、工具守卫
```

## 工具组织

规则：`<mod id>/<primitive>`。

- `action`：改变世界/玩家状态
  - `combat`：战斗、Boss、自卫
  - `survival`：拾取、挖掘、方块交互、容器/背包、合成、交易、进食
  - `pathing`：移动、寻路、搭高、载具、MLG
- `perception`：只读
  - `environment`：地形、方块、实体、扫描、地图
  - `self`：血量、饥饿、饱食度、背包、物品/书/告示牌
- `base`：连接、状态、保存/重同步、截图
- `transaction`：任务、脚本、取消/挂起、事件等待

原版工具的 `mod id` 是 `minecraft`；Create/JEI/Xaero 等按模组分目录。

## 返回包

除 `wait_event` 外，所有调用立即返回。返回默认包含：

```text
infoTxt
weather, gameTime, realTime
health, food, saturation
reachability    16x16 可达性（reachable_synthese）
scanSurface     表面扫描
entities        64x64 实体列表
inventory       背包占用 + 主物品栏
extendable      AI 编写的 .zff/observe.mjs 合并字段
observation     同一份快照（结构化）
taskId/state/jobId/result
```

感知/基础工具通常在 25ms 宽限内已完成，直接带 `result`；行为工具立即返回 `taskId`，由 `task_status` 查询。

## 工作池

- 每次调用创建一个 task 对象；
- 行为工具在后台运行，不阻塞下一次调用；
- `task_cancel` 取消关联 Bridge job；
- `task_suspend` / `task_resume` 为协作式；Bridge job 不能在 tick 中暂停；
- `run_script` 把 LLM 编写的脚本作为 task 执行，脚本可用 `call/observe/sleep/log`。

## 事件等待

`wait_event` 是唯一阻塞调用，最多 30 秒；没有事件时返回空列表，AI 可把它当作“休息/等待”。

## 边界

- 游戏端（Bridge mod）不保存 AI 记忆；
- 插件负责 session 记忆；
- 插件包集成独立 client 和 skill；AI 通过 `zff_client` 代理，`serve` 启动内置 client；
- 不依赖服务端安装 Bridge；
- 旧的 旧后台适配器/进程/端口已删除。
