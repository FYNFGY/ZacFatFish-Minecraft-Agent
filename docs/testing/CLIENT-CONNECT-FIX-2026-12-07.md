# 2026-12-07 · CLI 插件无法连接客户端

## 现象

DSH 日志：

```text
▶ 被拒绝：client_not_running no client endpoint at
D:\MC Agent Play\.zff-client\client.json
```

同时游戏进程在线，Bridge 实例正常：

```text
instance 8ce95199-5d75-4568-91b8-c8b2bb71745e
port 51954
inWorld true
```

## 根因

有 5 个问题叠在一起：

1. `refreshEnv()` 里旧的 `clientOnly` 分支直接：

   ```js
   new ClientApi({ home: process.env.ZFF_CLIENT_HOME || undefined })
   ```

   没有传 workspace，也没有启动内嵌 client。`undefined` 让 SDK 退回默认目录
   `C:\Users\ALIENWARE\AppData\Local\zff-client`，和真正的
   `D:\MC Agent Play\.zff-client` 不一致。

2. `startEmbeddedClient()` 用：

   ```js
   spawnImpl(process.execPath, [...])
   ```

   `process.execPath` 在 DSH 宿主里是 **DeepSeek Harness.exe / Electron**，不是 Node，
   所以内嵌 `cli.mjs serve` 根本没启动。

3. `new ClientApi()` 在缺少 `client.json` 时会 **在构造函数里抛异常**；原代码把构造函数放在
   `try` 外面，所以“启动内嵌 client”的 catch 永远没有执行。

4. `readChat()` / `zff_shutdown` 的 `clientOnly` 分支也独立 `new ClientApi({ home: undefined })`，
   即使环境检查通过，聊天/下线仍会读默认目录。现统一走 `ensureClientApi(ws)`。

5. **残留的 client.json**：DSH 重启后旧 client 进程已死，但
   `D:\MC Agent Play\.zff-client\client.json` 还在。`ClientApi` 构造成功、`status` 报
   `fetch failed/disconnected`；旧逻辑只对 `client_not_running` 启动新 client，于是永远连不上。
   现在任何 endpoint 失联错误都会触发内嵌 client 重启并重新发现实例。

## 修复

[main.mjs](<MCP Development/src/plugin/zff-mc/src/plugin/main.mjs>)

- `refreshEnv()` 的 `clientOnly` 分支改为调用 `checkClients(ws)`，使用真实的 workspace。
- `ClientApi` 构造移入 `try`，缺少 endpoint 才会进入启动流程。
- `startEmbeddedClient()` 改用 `cliNode()`：
  - `cfg.cli.nodePath`
  - `ZFF_MC_NODE` / `NODE`
  - 当前 `process.execPath` 是 node 时直接用
  - 常见 Node 路径 / PATH 的 `node`
- `ensureClientApi()` 启动 client 后自动选择 **live 且未占用** 的 Bridge 实例并 `connect()`，
  不再要求 AI 手动 connect。

profile 也显式指定：

```yaml
clientOnly: true
cli:
  nodePath: "D:\\Node\\node.exe"
```

## 验证

使用真实在线实例（port 51954）测试：

```json
{"ok":true,"source":"standalone",
 "instance":{"id":"8ce95199-...","inWorld":true,"port":51954}}
```

```json
{"ok":true,"connected":true,
 "workspace":"D:\\MC Agent Play",
 "instance":{"id":"8ce95199-...","port":51954}}
```

`zff_env` 和 `cli {command:"status"}` 都通过，自动连接成功。

测试结束后测试用 client 已停止，游戏实例保持运行。
