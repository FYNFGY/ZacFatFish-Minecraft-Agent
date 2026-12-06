# ZFF MC · Tools 模式

这是 **插件 in-process 工具版**：游戏工具由 `@local/zff-mc` 在 DSH 进程内直接注册，不经过 MCP server，也不依赖独立 CLI 进程。

```text
DSH process
  └─ @local/zff-mc
       ├─ createToolRuntime()
       ├─ reg.register(mcp__mc__*) × 132
       └─ Bridge HTTP 127.0.0.1:49943
```

`mcp__mc__*` 是保留的历史工具名前缀；**不是 MCP 协议**。

## 两种默认模式

- **服务器陪玩**：preset `ZFF MC Mode`，prompt `defaults/{tools,rules,persona}.md`
- **通关游戏**：preset `ZFF MC 通关 Mode`，prompt `defaults/completion/{tools,rules,persona}.md`
  - 在任一 ZFF 模式会话里输入 **`通关游戏`**：自动切换 prompt、写 running、立即开始。
  - 通关路线：木头/石工具 → 铁/桶 → 下界 → 烈焰棒 → 珍珠/眼睛 → 要塞 → 末地 → 龙。

## 配置

```yaml
- id: zff-mc
  name: "@local/zff-mc"
  config:
    workspaceDir: "D:\\MC Agent Play2"
    clientOnly: false          # tools 模式；true 才退回 zff_client/client
    toolPrefix: "mcp__mc__"    # 历史前缀，插件进程内注册
```

- `clientOnly: false`（默认）：注册 132 个原生工具 + 11 个 root 工具。
- `clientOnly: true`：只做提示词/会话治理，游戏工具由 `zff_client` 代理独立 client。
- 两者共用 `src/tool-core`。

## 结构

```text
src/tool-core/       132 个工具源、registry、manifest
src/plugin/main.mjs  in-process 注册、run switch、prompt 注入
src/client/          独立 client（仅 clientOnly/调试）
skills/zff-client/   CLI 使用说明
defaults/            陪玩 A/B/C
defaults/completion/ 通关 A/B/C
```

## 使用

```powershell
dsh plugin --profile desktop add link:D:/mc/zff-tools/src/plugin/zff-mc
```

新会话选择「ZFF MC Mode」或「ZFF MC 通关 Mode」。工具列表里应直接出现：

```text
mcp__mc__get_state
mcp__mc__job_status
mcp__mc__batch
...
```

没有 `mcp__mc__*` 时先完全重启 DSH；这是插件进程内注册失败，不是 MCP server 掉线。

## 测试

```powershell
node selfcheck.mjs
node D:/mc/zff-tools/test/plugin-completion-mode.mjs
node D:/mc/zff-tools/test/loop-runtime.mjs
```
