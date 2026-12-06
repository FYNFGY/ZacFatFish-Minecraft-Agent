# 人类调试器（Iteration 3）

## 启动

```powershell
src\client\bin\zff-debug.exe
# 或开发模式
node src/client/debug/cli.mjs
```

默认：

- 在 `client.json` 发现已运行的 client；
- 没有 client 时自动启动 `zff-client serve`；
- 打开浏览器图形界面；
- 关闭调试器会关闭它自动启动的 client。

参数：

```text
--port N
--home DIR
--workspace DIR
--no-open
--no-auto-client
```

## 图形界面

- Client / Game / Brain 状态
- Observation 快照
- Tasks
- Agent 步骤
- Console 日志
- 底部命令行

## 命令行

| 命令 | 作用 |
|---|---|
| `/help` | 命令列表 |
| `/status` | client 状态 |
| `/instances` | 实例与占用 |
| `/connect <id>` | 连接实例 |
| `/observe` | 默认观察包 |
| `/tools` | 工具目录 |
| `/tool <name> <json>` | 直接调用工具 |
| `/game` | 启动器状态 |
| `/launch <json>` | 启动游戏 |
| `/stop` | 停止游戏 |
| `/wait <seconds>` | wait_event |
| `/agent <goal>` | 启动 AI 循环 |
| 自然语言 | 等同于 `/agent <文本>` |

## AI 循环

调试器不自带模型；配置 OpenAI-compatible endpoint：

```powershell
$env:ZFF_LLM_BASE="https://api.example.com/v1"
$env:ZFF_LLM_KEY="..."
$env:ZFF_LLM_MODEL="..."
src\client\bin\zff-debug.exe
```

输入目标后：

1. 取 observation；
2. 模型返回 `{"tool":"...","args":{...}}`；
3. 执行工具；
4. 追加步骤/结果；
5. 直到 `{"finish":true,...}` 或达到步数上限。

模型没有响应时仍可用 `/tool` 手工体验工具链。

## exe

[build-client-exe.mjs](../../scripts/build-client-exe.mjs) 生成：

```text
src/client/bin/
├─ zff-client.exe
├─ zff-debug.exe
├─ zff-client.mjs
├─ zff-debug.mjs
└─ node.exe
```

两个 exe 是同一份 C# 薄启动器，按自身文件名选择对应 `.mjs`；它们会在退出时对 Node 子进程执行 `taskkill /T /F`，避免 node/game 残留。

## 验收

```powershell
node test/client-debug.mjs
node test/run-all.mjs
node scripts/build-client-exe.mjs
src\client\bin\zff-client.exe help
src\client\bin\zff-debug.exe --help
```
