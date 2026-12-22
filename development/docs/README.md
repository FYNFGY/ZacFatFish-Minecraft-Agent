# ZFF MC Agent — 文档总入口

本目录是项目的**全局文档**。阶段文档在各 `Ph<N>/` 子目录，验证记录在仓库根部的
`test/test_log/Ph<N>/`。

## 当前

- [00-overview/CLIENT-ARCHITECTURE.md](00-overview/CLIENT-ARCHITECTURE.md) — 客户端执行循环/工具分层/工作池
- [00-overview/STANDALONE-CLIENT.md](00-overview/STANDALONE-CLIENT.md) — 独立 client / lease / API / SDK
- [00-overview/LAUNCHER.md](00-overview/LAUNCHER.md) — 启动器 / 账号 / 子进程生命周期
- [00-overview/DEBUGGER.md](00-overview/DEBUGGER.md) — 人类调试器 / 命令行 / AI 循环
- [00-overview/MOD-PACKAGES.md](00-overview/MOD-PACKAGES.md) — 已安装模组过滤 / .zpck / 插件瘦身
- [00-overview/MEMORY.md](00-overview/MEMORY.md) — 插件 session 记忆
- [00-overview/Mission.md](00-overview/Mission.md) — 当前任务
- [Ph10/README.md](Ph10/README.md) — 客户端基础验收
- [Ph11/README.md](Ph11/README.md) — Ph11 状态/结果/工具契约设计
- [Ph12/README.md](Ph12/README.md) — Ph12 仓库结构迁移与收尾
- [Ph12/2026-12-22.md](Ph12/2026-12-22.md) — Ph12 开发日志
- [Ph12 release](../release/Ph12/README.md) — Ph12 编译产物与校验
- [../readme.md](../readme.md) — 项目入口

## 工具使用文档（已迁入 skill）

工具协议、工具目录、持久 CLI 和 AI 玩家手册统一放在 skill 包，避免与运行时提示词产生第二份说明：

- [../src/skills/zff-client/SKILL.md](../src/skills/zff-client/SKILL.md) — 唯一入口
- [../src/skills/zff-client/references/TOOL-PROTOCOL.md](../src/skills/zff-client/references/TOOL-PROTOCOL.md) — 调用/返回包/task/wait_event/run_script
- [../src/skills/zff-client/references/TOOL-CATALOG.md](../src/skills/zff-client/references/TOOL-CATALOG.md) — 游戏原语与 root 工具
- [../src/skills/zff-client/references/CLI-REPL.md](../src/skills/zff-client/references/CLI-REPL.md) — 持久 CLI / args-file / 状态与掉落物返回
- [../src/skills/zff-client/references/AI-PLAYER-MANUAL.md](../src/skills/zff-client/references/AI-PLAYER-MANUAL.md) — AI 玩家手册

## 说明

- 源码项目根位于 `development/src/`（Node/JS 项目的 `package.json`、`src/`、`scripts/`、`skills/` 和自动化测试都在此）。
- 编译产物在 `development/release/Ph<N>/`。
- 本地测试环境在 `test/test_env/`，验证证据在 `test/test_log/Ph<N>/`。
- 旧的架构/M0–M2 迁移记录和 Ph1–Ph9 历史阶段文档没有保留到当前目录；它们的源码历史仍在 Git 中。
- 工具使用说明以 `development/src/skills/zff-client` 为唯一来源。
