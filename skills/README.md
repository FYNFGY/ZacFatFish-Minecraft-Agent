# ZFF Client skills

独立 client 只有一个 skill：`zff-client`。

它告诉模型/Harness 如何：

- 发现并启动 `zff-client serve`
- **只能通过 CLI** 选实例、连接、调用工具（禁止 SDK/HTTP/自写脚本）
- 处理 lease 占用、单游戏限制、异步 task/job
- 启动/停止游戏（含无头 HMC 的注意事项）
- 管理 `.zpck` 模组扩展包
- 处理常见错误
- 查看工具协议、工具目录、持久 CLI 和 AI 玩家手册

## 参考文档

所有工具使用文档都在 `zff-client/references/`，不再放在 `docs/`：

- [TOOL-PROTOCOL.md](zff-client/references/TOOL-PROTOCOL.md)
- [TOOL-CATALOG.md](zff-client/references/TOOL-CATALOG.md)
- [CLI-REPL.md](zff-client/references/CLI-REPL.md)
- [AI-PLAYER-MANUAL.md](zff-client/references/AI-PLAYER-MANUAL.md)

## 硬性规则

AI 操作游戏时只能运行 `zff-client` CLI 子命令；不得 import SDK、不得写 `.mjs` 编排脚本、不得直接调 client HTTP API。CLI 缺能力时先补 CLI，不得绕过。

## 加载

```text
zff-client
```

不再有 gameplay/combat/jobs/create/dev/troubleshoot 子 skill；旧的 7 个工具类 skill 已删除。

## 状态

仅内容编写，未部署到 `.dsh`/profile；部署另行处理。
