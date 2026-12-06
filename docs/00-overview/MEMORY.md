# Session 记忆

## 位置

```text
<workspace>/.zff/sessions/<sessionId>.md
```

- 纯文本 Markdown，可复制到另一台电脑；
- 每个 DSH session 一个文件；
- 游戏端（Bridge mod）不再保存记忆；
- 记忆由插件在 `agent/pre-step` 注入，内容变化才重投。

## 工具

| 工具 | 作用 |
|---|---|
| `zff__memory_read` | 读取当前 session 记忆 |
| `zff__memory_write` | replace/append 写入 |
| `zff__memory_list` | 列出同工作区 session 记忆 |

## 新 session

进入 ZFF Mode 时：

1. 检查工作区 `.zff/sessions/<sessionId>.md`；
2. 不存在则创建空模板；
3. 存在且非空则在 pre-step 注入（最多 16KB）；
4. 玩家/LLM 可用 `memory_write` 更新。

## 后续（待改进）

- 跨电脑同步/导入导出 UI；
- 记忆摘要/去重；
- 多 session 合并策略。

当前先保证文本可移植、按 session 隔离。
