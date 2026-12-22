# ZFF MC Release — Ph12

本目录是 Ph12 的编译产物。构建命令（从 `development/src`）：

```powershell
node scripts/build-release.mjs
```

## 产物

| 文件 | 用途 |
|---|---|
| `ZFF Bridge.jar` | 放入客户端 `mods/`（NeoForge 1.21.1） |
| `zff-client.zip` | 独立 client 压缩包：CLI、源码、内置 zpck |
| `zff-mc-plugin.zip` | DSH 插件压缩包：内置 client + skill + 默认提示词 |
| `client/` | `zff-client.zip` 的本地解包副本（不入 git） |
| `zff-mc-plugin/` | 插件的本地解包副本（不入 git） |
| `skills/` | skill 副本 |
| `SHA256SUMS.txt` / `release.manifest.json` | 校验与升级 |

## 模型

- 独立 client：实例租约、连接、启动器、调试器、工具执行
- 129 个游戏原语 + 11 个 root 工具，按已安装 mod/版本暴露
- 模组工具通过 `.zpck` 激活；内置 create/jei/xaero 包
- 插件默认 `clientOnly`：只注册 8 个控制/代理工具，通过 `zff_client` 调用内置 client
- 插件包内包含 `src/client` 与 `skills/zff-client`；`zff_client {action:"serve"}` 启动内置 client
- 无 MCP server / daemon / 端口

## 安装

见 `INSTALL.md`；升级/回滚见 `UPGRADE.md` / `ROLLBACK.md`。

## 版本控制

Ph12 起，打包产物（jar/zip、manifest、校验和、安装说明和 skill 副本）随阶段提交到
`development/release/Ph12/`。`client/` 与 `zff-mc-plugin/` 是解包副本，体积较大，保持在本地并由
`.gitignore` 排除。
