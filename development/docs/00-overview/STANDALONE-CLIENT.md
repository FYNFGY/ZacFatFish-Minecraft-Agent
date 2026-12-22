# 独立 Client（Iteration 1）

## 目标

Client 可以脱离 DSH 独立运行；其他 agent 通过本地 HTTP API 或 SDK 调用它。DSH 插件以后只保留上下文/提示词。

## 组成

```text
src/client/
├─ core/
│  ├─ client.mjs       ZffClient：实例、连接、session loop
│  ├─ instances.mjs    发现 + 选择 + attach
│  ├─ leases.mjs       跨进程实例租约
│  ├─ server.mjs       localhost HTTP API
│  └─ paths.mjs        ZFF_CLIENT_HOME / token / endpoint
├─ sdk.mjs             discover + ClientApi
├─ cli.mjs             zff-client 命令
└─ bin/zff-client.*    可执行入口
```

## 使用

```powershell
node src/client/cli.mjs serve --workspace D:\mc --port 0
node src/client/cli.mjs instances
node src/client/cli.mjs connect <instance-id>
node src/client/cli.mjs call get_state
node src/client/cli.mjs observe
node src/client/cli.mjs tools
```

`serve` 会写 `<ZFF_CLIENT_HOME>/client.json`：

```json
{ "pid": 1234, "port": 49152, "token": "...", "version": "0.1.0" }
```

其他 agent：

```js
import { ClientApi, discover } from '.../src/client/sdk.mjs'
const api = new ClientApi({ endpoint: discover() })
await api.connect('fake.json')
console.log(await api.call('get_state'))
```

或直接 HTTP：

```text
GET  /v1/status
GET  /v1/instances
POST /v1/connect       {"instanceId":"..."}
GET  /v1/tools
POST /v1/tools/get_state
GET  /v1/observe
GET  /v1/tasks
POST /v1/tasks/<id>/cancel
POST /v1/wait_event
POST /v1/script
```

所有 `/v1/*` 都要求 `Authorization: Bearer <client.json.token>`。

## 实例租约

- 连接前在 `<ZFF_CLIENT_HOME>/leases/<instance>.lock` 原子创建租约；
- 第二个 client 看到 `occupied`，不会抢占；
- 租约记录 `pid/ownerId/port/gameDir`；
- 进程死了才视为过期，可以清理；
- 正常关闭/断连会删除租约。

## 与 DSH 的关系

- 插件包内置 `src/client`（含 `cli.mjs`）和 `skills/zff-client`；
- 插件通过 `zff_client` 代理附加已运行 client；没有时用 `{action:"serve"}` 启动内置 client；
- **进程、API、实例选择和 lease 仍由独立 client 负责**；
- AI 只调用插件 `zff_client`，不直接 SDK/HTTP/node CLI；插件默认 `clientOnly`。

## 验收

```powershell
node test/client-core.mjs
node test/run-all.mjs
```

测试使用假 Bridge HTTP 服务，覆盖发现、租约冲突、连接、调用、task/job、HTTP API 和 SDK。
