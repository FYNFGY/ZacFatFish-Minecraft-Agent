# ZFF MC 安装

前提：Windows、Minecraft Java 1.21.1 + NeoForge。

## 1. 客户端模组

把 `ZFF Bridge.jar` 放入客户端实例的 `mods/`。

## 2. 独立 client

解压 `zff-client.zip`，在 `bin/` 下：

```powershell
zff-client.exe serve --workspace <你的工作区>
```

`bin/` 同时包含 `zff-client.exe` 和 `zff-debug.exe`。

启动游戏：

```powershell
zff-client.exe launch --profile <headlessmc-profile> --headless
# 或官方账号
zff-client.exe login
zff-client.exe launch --provider java --account <name> --headed
```

## 3. 瘦插件（可选，用于 DSH 上下文）

```powershell
dsh plugin --profile desktop add link:"<解压后的 zff-mc-plugin 目录>"
```

插件默认只做提示词/上下文/会话治理，并暴露 `zff_client` 代理；游戏工具在独立 client 中执行。

## 4. 模组工具

client 只暴露游戏已安装且版本匹配的模组工具。内置 `.zpck` 在 `client/zpck/`；安装第三方包：

```powershell
zff-client.exe install path\to\demo+1.2.0.zpck
zff-client.exe mods
```

## 5. 调试器

```powershell
zff-debug.exe
```

浏览器打开图形调试端；命令行支持 `/observe`、`/tool`、`/launch`、`/agent`。

## 6. 验证

```powershell
node test/run-all.mjs
```
