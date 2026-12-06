# MCP 版本与 CLI 功能同步

这个分支保留原始 MCP 运行结构：

```text
mcp-server/      MCP 工具服务器
zff-bridge/      NeoForge Bridge（已同步 CLI 分支的 86 个 Java 源文件）
zff-mc-plugin/   DSH 插件（MCP 模式 + 通关模式）
```

同时加入 CLI 分支的全部源码与配套文件：

```text
src/client/      CLI client、SDK、launcher、debugger
src/plugin/      集成 client/skill 的新插件源码
src/mod/         CLI 分支的 Bridge 源码
skills/          zff-client skill
scripts/         构建/检查脚本
test/            CLI 与插件测试
```

## 已同步的行为

- Bridge：`MovementWatch`、`InventoryService`、`CombatBehaviorJob`、`SchematicTools`、`XaeroMapSupport` 等。
- 插件：两套 prompt 模式（服务器陪玩 / 通关游戏）、`通关游戏` 自动触发、下矿/远征前置、长动作决策检查。
- MCP server：补齐 `query_entities`/`query`/`collect_item`/`combat_job`/`query_xaero_map`/`schematic_list`/`schematicannon_status` 等 MCP 注册。
- 插件通关版使用 `mcp__mc__*`，不依赖 `zff_client`。

## 使用

沿用旧 MCP 启动方式：

```powershell
cd mcp-server
npm install
npm start
```

插件按旧方式链接 `zff-mc-plugin`，重启 DSH 后选择：

- `ZFF MC Mode`：服务器陪玩
- `ZFF MC 通关 Mode`：通关游戏

在任意目录的 ZFF 会话输入 `通关游戏` 也会自动切到通关模式。

## 工具面

CLI 的 132 个工具名已经全部出现在 MCP server 中；MCP server 另外保留自己的 `memory_list`/`memory_read`/`memory_write`，所以总数是 **135**（132 CLI 名 + 3 个 MCP 内存工具）。

高级 Create/蓝图工具（`schematic_search`、`schematic_download`、`schematicannon_load`、`schematicannon_print`）也已注册；它们复用 `src/plugin/zff-mc/src/tool-core/lib` 的纯 Node helpers。

## 测试

```powershell
node zff-mc-plugin/selfcheck.mjs
node test/loop-runtime.mjs
node test/client-core.mjs
node test/plugin-completion-mode-mcp.mjs
```
