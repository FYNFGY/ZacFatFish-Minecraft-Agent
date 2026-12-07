# 2026-12-07 · 未点开始游戏却能操作

## 证据

- `mine_block` job `j-17-97489c` 创建于 `20:18:06`
- 日志第一次记录「开始游戏」是 `20:20:21`
- 当时 `D:\MC Agent Play\runtime\zff-run.json` 是 `state:"idle"`

也就是说 AI 在玩家点开始之前就已经提交了游戏 job。

## 原因

CLI-only 插件的工具守卫里写死了：

```js
if (n === 'cli') return true
```

`requireRunSwitch` 只对原生 `zff__*` 工具生效，`cli` 是唯一游戏入口，却永远放行。
因此 AI 可以在 `run=idle` 时直接：

```text
cli {command:"mine_block ..."}
```

`cli` 内部还会自动启动/连接 client，所以看起来“游戏已经开始了”。

## 修复

`cli` execute 入口增加硬门禁：

```js
if (cfg.requireRunSwitch !== false && !CLI_IDLE_ALLOWED.has(verb)) {
  if (runStateOf(agent).state !== 'running') {
    return { ok:false, error:'not_started', message:'先点开始游戏' }
  }
}
```

未开始时只允许控制/状态命令：

```text
status instances serve stop_client connect disconnect tools game tasks
```

`get_state`、`mine_block`、`collect_item`、`chat` 等游戏命令返回：

```json
{"ok":false,"error":"not_started","message":"玩家还没有点「开始游戏」（▶）。先点开始，再操作游戏。"}
```

## 会话绑定

`zff-run.json` 里的 sessionId 必须来自**当前页面**。旧逻辑在 `session` 缺失/未命中时
会 `pickAgent(null)`，可能选中另一个会话（standard），于是 ▶ 写进了别的 session。

修复：

- `/api/zff-mc/run` 现在要求显式 session；没有就返回 `no_session`，不再猜最近 agent。
- 设置页自带 sessionId 但插件尚未看到该 agent 时，创建带 `zffMode` 的 session-bound 代理；
  不会退回 standard。
- 页面刷新后重新点 ▶，run 状态才会落到本窗口。

## 生效

重启 DSH 后加载新插件。之后必须点「开始游戏」才能调用游戏命令。
