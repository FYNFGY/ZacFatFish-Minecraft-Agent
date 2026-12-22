# 升级说明

1. 备份旧 `release/`（至少保留 `ZFF Bridge.jar`、`zff-client.zip`、`zff-mc-plugin.zip`、`release.manifest.json`）。
2. 用新 `ZFF Bridge.jar` 覆盖客户端 `mods/`（新增 `modVersions`，用于 zpck 版本匹配）。
3. 解压新 `zff-client.zip`，替换 `bin/`；重新启动 `zff-client.exe serve`。
4. 用新 `zff-mc-plugin/` 覆盖插件目录；插件默认 `clientOnly`，只保留上下文/提示词/`zff_client` 代理。
5. 重启 DSH 与 Minecraft；旧 session 记忆在 `<workspace>/.zff/sessions/<sessionId>.md`，可手工复制。
6. 内置 zpck 在 `client/zpck/`；旧的自定义工具请重新打成 `mod+version.zpck`。

注意：插件不再注册 `zff__*` 游戏工具；旧模式需显式 `clientOnly:false` 才保留兼容路径。
