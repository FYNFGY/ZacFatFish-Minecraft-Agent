# ZFF MC（DSH 插件）

Minecraft 陪玩 / 通关插件：**client 与 skill 已集成进插件包**。

```text
zff_client 代理（serve 启动内置 client）
  → execute / observe
  → LLM 记忆 / 决策
```

## 两种默认模式

- **服务器陪玩**：preset `ZFF MC Mode`，prompt `defaults/{tools,rules,persona}.md`
- **通关游戏**：preset `ZFF MC 通关 Mode`，prompt `defaults/completion/{tools,rules,persona}.md`
  - 在任一 ZFF 模式会话里输入 **`通关游戏`**：自动切换 prompt、写 running、立即开始，不需要 ▶。
  - 通关路线：木头/石工具 → 铁/桶 → 下界 → 烈焰棒 → 珍珠/眼睛 → 要塞 → 末地 → 龙。

## 结构

```text
src/client/          内置独立 client（cli.mjs、interactive、core、SDK）
skills/zff-client/   随插件分发的唯一 skill
defaults/            服务器陪玩 A/B/C
defaults/completion/ 通关 A/B/C
AI PLAYER MANUEL.md  插件运行时注入的手册
```

## 使用

- 安装：`dsh plugin --profile desktop add link:D:/mc/ZFF MC Agent Development/development/src/src/plugin/zff-mc`
- 新会话选择「ZFF MC Mode」或「ZFF MC 通关 Mode」
- 直说 **`通关游戏`** 也可从陪玩模式切到通关模式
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
- `defaults/completion/tools.md` / `rules.md` / `persona.md`：通关工具、路线阶段、速度通关人格
- `AI PLAYER MANUEL.md`：与 skill 同步的插件运行手册

## 测试

```powershell
node selfcheck.mjs
node D:/mc/ZFF MC Agent Development/development/src/test/plugin-client-only.mjs
node D:/mc/ZFF MC Agent Development/development/src/test/run-all.mjs
```
