# 启动器（Iteration 2）

## 目标

`zff-client` 可以启动一个无头/有头 Minecraft，并保证：

- 一个 client 进程最多一个游戏；
- 游戏是 client 的子进程或子进程树；
- 关闭 client / `stop` 会杀掉整棵进程树；
- 支持离线账号与官方账号；
- 启动后自动等待 Bridge 注册并连接，供其他 agent 调用。

不依赖游戏心跳判断存活。

## 两种 provider

### `hmc`（默认，无头）

```text
zff-client serve
zff-client launch --provider hmc --profile m1clean --headless
```

- 使用 HeadlessMC MCP 可执行文件启动，HMC 是 client 的直接子进程；
- 真正的 Java 游戏是 HMC 的子进程；
- 停止时对整个 PID 树 `taskkill /T /F`；
- `--headless` 默认 true。

环境变量：

```text
ZFF_HMC_EXE=D:\mc\ZFF MC Agent Development\test\test_env\tools\headlessmc-mcp\headlessmc-mcp-windows-x64.exe
ZFF_HMC_HOME=D:\mc\ZFF MC Agent Development\test\test_env\tools\hmc-home
```

### `java`（普通窗口 / 官方凭据）

```text
zff-client launch --provider java --version neoforge-21.1.228 --game-dir D:\mc\ZFF MC Agent Development\test\test_env\tools\client-working --headed
```

- 直接 `java` 启动，游戏是 client 的直接子进程；
- 从 `versions/<version>/<version>.json` 构建 classpath/参数，支持 `inheritsFrom`；
- 官方账号使用注入的 `accessToken/uuid/username`；
- 直接 Java 无头模式可能缺少 HMC 的 LWJGL patch，因此无头优先 HMC。

## 账号

### 离线

```powershell
zff-client launch --offline --username Tester
```

生成确定性的离线 UUID。

### 官方

首次登录：

```powershell
zff-client login
```

走 Microsoft device-code：

1. 打开输出的 URL；
2. 输入 code；
3. 完成 Xbox/XSTS/Minecraft 认证；
4. token 保存到 `<ZFF_CLIENT_HOME>/accounts.json`（0600）。

之后：

```powershell
zff-client accounts
zff-client launch --provider java --account <name> --headed
```

也可以直接 `--auth-file` 导入现有启动器导出的：

```json
{ "username": "...", "uuid": "...", "accessToken": "..." }
```

`hmc` provider 不接受内联官方 token；官方账号请用 `java` provider，或在 HMC 内配置账号。

## 生命周期

```text
client 启动
  └─ GameManager.launch
       ├─ 检查 active：已有游戏 → game_already_running
       ├─ spawn HMC/Java
       ├─ 记录 pid/provider/account/profile
       ├─ 轮询 Bridge 注册（可跳过 --no-connect）
       └─ 连接新实例
client stop / close / 进程 exit
  └─ taskkill /PID <pid> /T /F
```

启动开关：

- `--no-connect`：只启动，不自动连接；
- `--headed`：HMC/Java 非无头；
- `--connect-timeout` 默认 120 秒。

## API

```text
GET  /v1/game
POST /v1/game/launch
POST /v1/game/stop
```

SDK：

```js
await api.launchGame({ provider:'hmc', profile:'m1clean', headless:true })
await api.game()
await api.stopGame()
```

## 验收

```powershell
node test/client-launcher.mjs
node test/client-core.mjs
node test/run-all.mjs
```

测试用 `exec` provider 启动真实子进程，验证单游戏、停止、client.close 联动、离线/官方账号和 Java 参数构建。
