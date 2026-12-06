# ZFF MC（DSH 插件）

Minecraft 陪玩插件：**client 与 skill 已集成进插件包**。

```text
zff_client 代理（serve 启动内置 client）
  → execute / observe
  → LLM 记忆 / 决策
```

## 结构

```text
src/client/          内置独立 client（cli.mjs、interactive、core、SDK）
skills/zff-client/   随插件分发的唯一 skill
defaults/            A 工具 / B 规则 / C 角色默认提示词
AI PLAYER MANUEL.md  插件运行时注入的手册
```

## 使用

- 安装：`dsh plugin --profile desktop add link:D:/mc/MCP Development/src/plugin/zff-mc`
- 新会话选择「ZFF MC Mode」
- AI 只调用 `zff_client`：
  - `{action:"status"}`
  - `{action:"serve"}` 启动内置 client
  - `{action:"call",name:"get_state",args:{}}`
  - `{action:"launch",args:{...}}`
  - `{action:"stop_client"}` 停内置 client（不杀游戏）
- 没有运行中的 client 时，先 `zff_client {action:"serve"}` 用内置 `src/client/cli.mjs` 启动一个。
- 玩家仍可先手动启动发布版 `bin\zff-client.exe`；插件会通过同一 home 连接。

## 默认提示词

- `defaults/tools.md`：工具入口、完整玩家状态、移动 3 秒 watchdog、追踪、tower、失败处理
- `defaults/rules.md`：无指令权限、一轮一个任务单元、汇报纪律、卡住处理
- `defaults/persona.md`：角色性格
- `AI PLAYER MANUEL.md`：与 skill 同步的插件运行手册

## 测试

```powershell
node selfcheck.mjs
node D:/mc/MCP Development/test/plugin-client-only.mjs
node D:/mc/MCP Development/test/run-all.mjs
```
