# ZFF MC Agent

Minecraft 客户端 AI 玩家：独立 client + NeoForge Bridge + 集成 client/skill 的 DSH 插件。

> 这是 **tools 分支**：插件在 DSH 进程内注册游戏工具，不依赖 MCP server/CLI 进程。架构与三版本对比见 [TOOLS.md](TOOLS.md)。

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

- 游戏原语 132 个 + root 工具 11 个；按 `mod id/{action,perception,base}` 组织
- 模组工具由 `.zpck` 按已安装 mod 版本激活
- 插件默认 `clientOnly`，不执行游戏工具；AI 只调用 `zff_client`
- 两套默认 prompt：**服务器陪玩**（`zff-mc`）与 **通关游戏**（`zff-mc-completion`）；任意目录输入 `通关游戏` 自动切通关并启动
- 无 MCP server / daemon / 端口

## 目录

| 路径 | 内容 |
|---|---|
| `src/client/` | 独立 client、SDK、launcher、debugger、CLI |
| `src/client/zpck/` | 内置 create/jei/xaero 扩展包 |
| `src/plugin/zff-mc/` | 插件（内置 client + skill + 提示词） |
| `src/mod/mod-mdk/` | NeoForge ZFF Bridge 模组 |
| `skills/zff-client/` | 唯一 client skill |
| `docs/` | [docs/README.md](docs/README.md) |
| `test/` | 32 suites，含 lease/launcher/zpck/debugger/plugin |
| `release/` | 本地构建产物：Bridge jar、client zip、plugin zip |

## 快速命令

```powershell
npm install
node test/run-all.mjs
node src/client/cli.mjs help
node scripts/build-zpck.mjs
node scripts/build-release.mjs
```

`scripts/build-release.mjs` 的输出全部写入 `release/`。`release/` 里的二进制默认不进入 git；只保留 `release/README.md`，避免把 30MB+ 的 zip 和运行时二进制塞进仓库。

## Git

- 本地仓库已初始化，远端沿用 GitHub 项目 `FYNFGY/ZacFatFish-Minecraft-Agent`
- 源码、测试、文档、skill 都受版本管理
- 构建产物在 `release/`，按 `.gitignore` 排除；网络恢复后可直接 push

关键文档：

- [独立 client](docs/00-overview/STANDALONE-CLIENT.md)
- [启动器](docs/00-overview/LAUNCHER.md)
- [调试器](docs/00-overview/DEBUGGER.md)
- [模组/.zpck](docs/00-overview/MOD-PACKAGES.md)
- [工具协议](skills/zff-client/references/TOOL-PROTOCOL.md)
