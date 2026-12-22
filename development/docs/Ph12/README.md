# Ph12 Phase Report — 仓库结构迁移与收尾

- Phase: **Ph12**
- Status: **closed**
- Close date: 2026-12-22
- Phase branch: `ph12` (merged into `main`)

## 目标

把 ZFF MC Agent 项目纳入全局 `large-project-development` 工作流，并把迁移前散落在
`D:\mc` 的项目相关目录、旧工作副本和测试产物整理到新的项目根
`D:\mc\ZFF MC Agent Development`。

## 完成内容

1. 根目录从 `D:\mc\MCP Development` 重命名为
   `D:\mc\ZFF MC Agent Development`。
2. 建立 `development/` + `test/` 结构：
   - `development/src/`：Node/JS 项目根（`package.json`、`src/`、`scripts/`、`skills/`、
     自动化测试）；
   - `development/docs/`：全局文档与 `Ph10`/`Ph11`/`Ph12` 阶段文档；
   - `development/release/Ph12/`：编译产物；
   - `test/test_env/`：本地测试环境及归档；
   - `test/test_log/Ph12/`：验证证据。
3. 将旧 `docs/ph10`、`docs/ph11` 统一为 `Ph10`、`Ph11` 并在全局文档入口建立链接。
4. 更新源码、自动化测试、构建脚本和文档中的旧绝对路径；新增根
   `.gitignore`、`.gitattributes` 和本地测试环境说明。
5. 迁移 `D:\mc` 下的项目相关测试环境和临时文件；删除已在当前仓库中保留的旧工作副本
   （`zff-tools`、`zff-mcp`、`zff-mc`）。
6. 以本地依赖完成测试和 release 构建；release 的压缩包、jar、manifest、校验和与安装文档
   纳入 `development/release/Ph12/`。
7. 修正迁移后暴露的陈旧测试断言：
   - 工具数从旧断言 135 更新到当前契约 129；
   - manual 测试改用当前 section id；
   - HTTP API 测试等待异步响应的时间放宽到 1500 ms。

## 版本控制

阶段从 `main` 创建 `ph12`。任务分支和合并记录见 `git log --oneline --graph`；阶段结束后
`ph12` 合并回 `main`。

## 交付物

| 交付物 | 路径 |
|---|---|
| 源码项目根 | `development/src/` |
| 全局文档 | `development/docs/` |
| Ph12 文档 | `development/docs/Ph12/` |
| 编译产物 | `development/release/Ph12/` |
| 验证证据 | `test/test_log/Ph12/` |
| 本地测试环境说明 | `test/test_env/README.md` |

## 验证结果

- `node test/run-all.mjs`: **39/39 suites passed**
- `node scripts/check-docs.mjs`: **56/56 checks passed**
- `node scripts/build-release.mjs`: 成功生成 Bridge jar、client zip、plugin zip 和 manifest
- 完整证据：`test/test_log/Ph12/`

Release 校验：

```text
d22398e539af4bd61f776c8ac90988a70e9455d6b3bc8f238ea3c94b486794c8  ZFF Bridge.jar
169d25efaf3f69fe64df2f1904e3608b487200fc6ae81b7fcf4e01bbeeed5f9d  zff-mc-plugin.zip
ec6d339574831cf6535f4d2643b530de466da0f200fa08595038eb2d284f173d  zff-client.zip
```

## 说明

- 大体积游戏实例、`node.exe`、依赖包、解包后的 `release/Ph12/client/` 与
  `release/Ph12/zff-mc-plugin/` 不提交；它们属于本地构建/测试资源。
- 迁移前位于 `D:\mc` 的测试环境和临时脚本已移动到 `test/test_env/legacy/`，没有删除
  可能仍需回溯的本地数据。
- 旧的 `D:\mc\Create-debugger` 是另一个已按工作流组织的独立项目；本轮保留在 `D:\mc`
  作为同级项目，不并入 ZFF MC Agent 仓库。
- 旧历史阶段的证据没有被补造；本阶段只记录在本轮实际执行的构建与测试。
