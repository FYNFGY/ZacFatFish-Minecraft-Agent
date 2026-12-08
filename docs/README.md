# 文档总入口

## 当前

- [00-overview/CLIENT-ARCHITECTURE.md](00-overview/CLIENT-ARCHITECTURE.md) — 客户端执行循环/工具分层/工作池
- [00-overview/STANDALONE-CLIENT.md](00-overview/STANDALONE-CLIENT.md) — 独立 client / lease / API / SDK
- [00-overview/LAUNCHER.md](00-overview/LAUNCHER.md) — 启动器 / 账号 / 子进程生命周期
- [00-overview/DEBUGGER.md](00-overview/DEBUGGER.md) — 人类调试器 / 命令行 / AI 循环
- [00-overview/MOD-PACKAGES.md](00-overview/MOD-PACKAGES.md) — 已安装模组过滤 / .zpck / 插件瘦身
- [00-overview/MEMORY.md](00-overview/MEMORY.md) — 插件 session 记忆
- [00-overview/Mission.md](00-overview/Mission.md) — 当前任务
- [ph10/README.md](ph10/README.md) — 当前阶段与验收命令
- [ph11/README.md](ph11/README.md) — Ph11 状态/结果/工具契约设计
- [../README.md](../README.md) — 仓库入口

## 工具使用文档（已迁入 skill）

工具协议、工具目录、持久 CLI 和 AI 玩家手册统一放在 skill 包，避免与运行时提示词产生第二份说明：

- [../skills/zff-client/SKILL.md](../skills/zff-client/SKILL.md) — 唯一入口
- [../skills/zff-client/references/TOOL-PROTOCOL.md](../skills/zff-client/references/TOOL-PROTOCOL.md) — 调用/返回包/task/wait_event/run_script
- [../skills/zff-client/references/TOOL-CATALOG.md](../skills/zff-client/references/TOOL-CATALOG.md) — 132 个游戏原语 + root 工具
- [../skills/zff-client/references/CLI-REPL.md](../skills/zff-client/references/CLI-REPL.md) — 持久 CLI / args-file / 状态与掉落物返回
- [../skills/zff-client/references/AI-PLAYER-MANUAL.md](../skills/zff-client/references/AI-PLAYER-MANUAL.md) — AI 玩家手册

## 说明

旧的架构/M0–M2 迁移记录/Ph1–Ph9 历史阶段文档已删除；本目录只保留当前客户端架构、记忆与阶段文档。所有工具使用说明以 `skills/zff-client` 为唯一来源。
