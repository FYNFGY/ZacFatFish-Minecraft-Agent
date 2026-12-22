# ZFF MC Agent

Minecraft 客户端 AI 玩家：独立 client + NeoForge Bridge + 集成 client/skill 的 DSH 插件。

## 当前架构

```text
独立 ZFF client
  ├─ 实例发现/租约/连接
  ├─ 启动器（HMC/Java，离线/官方账号）
  ├─ 执行循环 + 工作池
  ├─ 人类调试器
  └─ 模组工具（已安装 mod + 版本 + .zpck）
        │ HTTP /rpc
        ▼
ZFF Bridge（NeoForge 客户端 mod）

DSH 插件
  ├─ 内置 src/client + skills/zff-client
  ├─ zff_client 代理（serve 启动内置 client）
  ├─ 上下文 / 默认提示词 / session 记忆 / 会话治理
  └─ AI PLAYER MANUEL.md
```

- 游戏原语 129 个 + root 工具 11 个；按 `mod id/{action,perception,base}` 组织
- 模组工具由 `.zpck` 按已安装模组版本激活
- 插件默认 `clientOnly`，不执行游戏工具；AI 只调用 `zff_client`
- 两套默认 prompt：**服务器陪玩**（`zff-mc`）与 **通关游戏**（`zff-mc-completion`）；任意目录输入 `通关游戏` 自动切通关并启动
- 无 MCP server / daemon / 端口

## 仓库结构

```text
ZFF MC Agent Development/
├─ development/
│  ├─ src/                Node/JS 项目根（package.json、src、scripts、skills、自动化测试）
│  ├─ docs/               全局文档与 Ph10/Ph11/Ph12 阶段文档
│  ├─ release/Ph12/       Ph12 编译产物
│  └─ readme.md
├─ test/
│  ├─ test_env/           本地测试环境（不入 git）
│  └─ test_log/Ph12/      Ph12 验证证据
├─ LICENSE
├─ .gitignore
└─ .gitattributes
```

## 目录

| 路径 | 内容 |
|---|---|
| `development/src/src/client/` | 独立 client、SDK、launcher、debugger、CLI |
| `development/src/src/client/zpck/` | 内置 create/jei/xaero 扩展包 |
| `development/src/src/plugin/zff-mc/` | 插件（内置 client + skill + 提示词） |
| `development/src/src/mod/mod-mdk/` | NeoForge ZFF Bridge 模组 |
| `development/src/skills/zff-client/` | 唯一 client skill |
| `development/docs/` | [全局文档入口](docs/README.md) |
| `development/src/test/` | 自动化测试 suites |
| `development/release/Ph12/` | Bridge jar、client zip、plugin zip、manifest、校验和 |
| `test/test_env/` | 本机测试环境路径与说明 |
| `test/test_log/Ph12/` | 构建与验证证据 |

## 快速命令

从 `development/src` 执行：

```powershell
npm install
node test/run-all.mjs
node src/client/cli.mjs help
node scripts/build-zpck.mjs
node scripts/build-release.mjs
```

`scripts/build-release.mjs` 的输出写入 `development/release/Ph12/`。

## Git 与阶段

- 远端沿用 GitHub 项目 `FYNFGY/ZacFatFish-Minecraft-Agent`
- 每个阶段从 `main` 创建 `ph<N>`；每个任务使用 `feature/` 或 `hotfix/` 分支
- 阶段结束前更新全局文档、阶段文档、测试证据和 release，再合并回 `main`
- `Ph12` 完成了目录结构迁移和收尾；详情见 [Ph12 阶段报告](docs/Ph12/README.md)

关键文档：

- [独立 client](docs/00-overview/STANDALONE-CLIENT.md)
- [启动器](docs/00-overview/LAUNCHER.md)
- [调试器](docs/00-overview/DEBUGGER.md)
- [模组/.zpck](docs/00-overview/MOD-PACKAGES.md)
- [工具协议](src/skills/zff-client/references/TOOL-PROTOCOL.md)
