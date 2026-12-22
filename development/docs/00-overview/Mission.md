# ZFF MC 当前 Mission

## 2026-12 四轮重构（已收口）

```text
独立 client（执行/观察/启动/调试/扩展）
        + 可选瘦插件（上下文/提示词/会话治理）
        + Bridge（客户端模组）
```

### 已完成

1. **独立 client**：实例发现、跨进程 lease、连接、HTTP API/SDK、CLI。
2. **启动器**：HMC/Java provider、离线/官方账号、单游戏、子进程树、关闭联动。
3. **人类调试器**：图形 GUI + 命令行 + OpenAI-compatible AI 循环；`zff-client.exe` / `zff-debug.exe` 同 bin。
4. **模组/扩展**：已安装 mod 版本过滤、`.zpck` 安装/激活、内置 create/jei/xaero 包；插件默认 `clientOnly`，只保留上下文/提示词/会话治理和 `zff_client` 代理。

### 验收

```powershell
node test/run-all.mjs        # 28 suites
node test/client-core.mjs
node test/client-launcher.mjs
node test/client-debug.mjs
node test/client-zpck.mjs
node test/plugin-client-only.mjs
node test/bridge-mod-versions.mjs
node scripts/check-docs.mjs
```

### 仍建议

- 实机进服验证默认观察包、HMC 启动和 modVersions；
- 按实际整合包调整内置 zpck 的版本范围。
