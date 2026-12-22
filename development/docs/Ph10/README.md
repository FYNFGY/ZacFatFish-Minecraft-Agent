# 当前阶段

## 已重构

- 129 个游戏原语，按 `mod id/{action,perception,base}` 组织
- 11 个 root 工具：`wait_event`、`task_*`、`run_script`、`memory_*`
- 插件前缀 `zff__`；无 后台服务/端口
- 每个游戏工具调用返回默认观察包；行为工具立即返回 taskId/jobId
- session 记忆按 `<workspace>/.zff/sessions/<sessionId>.md`

## 文档

- [架构](../00-overview/CLIENT-ARCHITECTURE.md)
- [协议](../../src/skills/zff-client/references/TOOL-PROTOCOL.md)
- [记忆](../00-overview/MEMORY.md)
- [工具目录](../../src/skills/zff-client/references/TOOL-CATALOG.md)

## 验收

```powershell
node test/run-all.mjs
node test/loop-runtime.mjs
node scripts/check-docs.mjs
```
