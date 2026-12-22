# Harness 原生工具按钮

插件详情页的 `Harness：开/关` 按钮用于切换游戏工具的传输层。

## 关闭（默认）

- 模型看到 `cli`
- 游戏操作通过 `cli {command:"..."}`
- 原生 `zff__*` 游戏工具不注册 / 不可用

## 开启

- 隐藏并禁用 `cli`
- 动态注册原生 `zff__*` 游戏工具（129 个）
- 模型直接调用 `zff__get_state`、`zff__mine_block` 等
- 关闭后恢复 `cli`，原生工具不再放行

状态保存在：

```text
<DSH_HOME>/zff-mc/settings.json
```

```json
{"forceHarnessTools": true}
```

路由：

```text
GET  /api/zff-mc/harness
POST /api/zff-mc/harness {"enabled":true}
```

按钮需要新版插件客户端 bundle；若页面仍是旧 UI，重启 DSH 后刷新。
