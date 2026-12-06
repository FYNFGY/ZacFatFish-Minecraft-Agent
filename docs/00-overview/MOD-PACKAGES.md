# 模组适配与 .zpck（Iteration 4）

## 只暴露已安装模组的工具

Client 连接后读取 Bridge `/info`：

```json
{
  "mods": { "create": true, "jei": true },
  "modVersions": {
    "minecraft": "1.21.1",
    "create": "6.0.1",
    "jei": "19.1.0"
  }
}
```

`ToolPackageManager` 按 `requires` 匹配版本：

- 没有该 mod → 不激活；
- 有 mod 但版本不在范围 → 不激活；
- 激活的 builtin package 才允许调用对应工具；
- 无 package 时 `zff__create_action` 等不出现在 `tools`，直接调用返回 `tool_unavailable_mod`。

Bridge 侧新增 `modVersions`（`Tools.java: loadedModVersions()`）。

## .zpck 格式

文件名：

```text
<modId>+<version>.zpck
```

内容：

```text
manifest.json
tools/...          # 可选源码/资源
```

manifest：

```json
{
  "format": "zpck/1",
  "id": "create",
  "version": "6.0.0",
  "requires": { "modId": "create", "version": ">=6.0.0 <7.0.0" },
  "tools": [
    { "name": "create_action", "builtin": true }
  ]
}
```

第三方声明式桥接工具：

```json
{
  "format": "zpck/1",
  "id": "demo",
  "version": "1.2.0",
  "requires": { "modId": "demo", "version": ">=1.0.0 <2.0.0" },
  "tools": [
    {
      "name": "demo_status",
      "bridgeTool": "demo_status",
      "description": "read demo state",
      "parameters": { "type": "object", "properties": {} }
    }
  ]
}
```

client 直接 `store.rpc(bridgeTool, args)`，不执行第三方 JS。

## 内置包

`scripts/build-zpck.mjs` 生成：

```text
src/client/zpck/create+6.0.0.zpck
src/client/zpck/jei+19.0.0.zpck
src/client/zpck/xaero+24.0.0.zpck
```

- `create`：10 个工具，`>=6.0.0 <7.0.0`
- `jei`：1 个工具，`>=19.0.0 <20.0.0`
- `xaero`：1 个工具，`>=24.0.0`

这些包包含源码副本，但 client 的 builtin handler 仍来自 tool-core，以便保持扩展包的声明/门禁语义。

## 安装

```powershell
zff-client install path\to\demo+1.2.0.zpck
zff-client packages
zff-client mods
```

API：

```text
GET  /v1/mods
GET  /v1/packages
POST /v1/packages/install {path,force}
POST /v1/packages/remove {id,version}
```

安装目录：

```text
<ZFF_CLIENT_HOME>/zpck/
<workspace>/.zff/zpck/
```

优先级：builtin → user → workspace；同名工具先到先得。

## 插件瘦身

默认 `clientOnly: true`：

- 插件只注册 8 个控制/代理工具（`zff_client` + 7 个原有控制）；
- 不注册任何 `zff__*` 游戏/root 工具；
- 不初始化 tool-core，不连接 Bridge，不执行游戏工具；
- 上下文、提示词 A/B/C、session memory、运行开关、刹车、UI/设置保留；
- DSH Agent 通过 `zff_client` 代理独立 client：

```json
{ "action": "call", "name": "get_state", "args": {} }
```

`clientOnly: false` 仅保留为旧兼容/回归模式，不是默认。

## 验收

```powershell
node test/client-zpck.mjs
node test/plugin-client-only.mjs
node test/bridge-mod-versions.mjs
node test/run-all.mjs
```
