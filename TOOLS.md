# ZFF MC · Tools 模式分支

这个分支是 **插件 in-process 工具版**，与 `cli`、`mcp` 是三种独立运行形态。

| 分支 | 入口 | 工具调用 | 依赖 |
|---|---|---|---|
| `cli` | `zff_client` / standalone CLI | CLI → client API → Bridge | 独立 CLI 进程 |
| `mcp` | `mcp-server` | MCP client → HTTP/stdio → Bridge | 外部 MCP server/端口 |
| `tools` | `@local/zff-mc` 插件 | 插件原生 tool → tool-core → Bridge | DSH 进程内，无 MCP/CLI |

## 关键点

- 插件在 `agent` 生命周期早期创建 `ToolRuntime`，把 132 个工具 + 11 个 root 工具注册到宿主 `tools` 服务。
- 工具名仍为 `mcp__mc__*`（历史兼容），但**不是 MCP 协议**。
- 不需要 57610/57612 端口，不需要 `start-mcp.ps1`。
- Bridge 仍是唯一外部依赖：`127.0.0.1:49943`。
- `clientOnly: false` 是默认；显式 `clientOnly: true` 才回到 CLI/client 代理模式。
- `toolPrefix: "mcp__mc__"` 是默认。

## 安装

```powershell
dsh plugin --profile desktop add link:D:/mc/zff-tools/src/plugin/zff-mc
```

profile：

```yaml
- id: zff-mc
  name: "@local/zff-mc"
  config:
    workspaceDir: "D:\\MC Agent Play2"
    clientOnly: false
    toolPrefix: "mcp__mc__"
```

## 验证

```powershell
cd D:\mc\zff-tools\src\plugin\zff-mc
node selfcheck.mjs
```

期望：`通过 170 · 失败 0`，其中包含：

```text
tools 分支默认 clientOnly=false
tools 分支默认 mcp__mc__ 前缀
tools: 进程内注册 132 个 mcp__mc__* + root
tools: get_state 是原生注册工具
```

## 与 `D:\mc\zff-mc` 的关系

`D:\mc\zff-mc` 是当前 DSH profile 正在使用的早期 tools 实现（不是 git 仓库）。本分支把它正式纳入 git，并基于最新 `cli` 分支的 132 个模块化 tool-core，而不是旧的 25 文件单体 core。
