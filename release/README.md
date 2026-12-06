# ZFF MC Release

本目录只放本地构建产物；源码在仓库根目录，构建命令：

```powershell
node scripts/build-release.mjs
```

## 产物

| 文件 | 用途 |
|---|---|
| `ZFF Bridge.jar` | 放入客户端 `mods/`（NeoForge 1.21.1） |
| `ZFF MCP Server.zip` | 旧版兼容包（若存在） |
| `client/` | 独立 client：CLI、源码、内置 zpck |
| `zff-client.zip` | `client/` 的压缩包 |
| `zff-mc-plugin/` | DSH 插件：内置 client + skill + 默认提示词 |
| `zff-mc-plugin.zip` | 插件压缩包 |
| `SHA256SUMS.txt` / `release.manifest.json` | 校验与升级 |

## 模型

- 独立 client：实例租约、连接、启动器、调试器、工具执行
- 132 个游戏原语 + 11 个 root 工具，按已安装 mod/版本暴露
- 模组工具通过 `.zpck` 激活；内置 create/jei/xaero 包
- 插件默认 `clientOnly`：只注册 8 个控制/代理工具，通过 `zff_client` 调用内置 client
- 插件包内包含 `src/client` 与 `skills/zff-client`；`zff_client {action:"serve"}` 启动内置 client
- 无 MCP server / daemon / 端口

## 安装

见 `INSTALL.md`；升级/回滚见 `UPGRADE.md` / `ROLLBACK.md`。

> `release/` 的二进制不入 git，只保留本 README；网络恢复后推送源码，发布产物单独上传到 GitHub Releases。
