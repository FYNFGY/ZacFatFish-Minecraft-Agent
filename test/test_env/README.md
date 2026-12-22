# ZFF MC Agent 本地测试环境

此目录记录本机测试环境。大型游戏实例、模组、日志和旧工作副本不进入 Git；目前它们保留在本目录的本地子目录中。

## 当前保留的内容

| 路径 | 用途 |
|---|---|
| `tools/` | HeadlessMC、HMC home、client working dir 等本地启动资源 |
| `legacy/` | 迁移前位于 `D:\mc` 的测试/运行目录和旧工作副本的归档 |
| `legacy/scratch/` | 迁移前散落在 `D:\mc` 根目录的分析脚本、日志和临时结果 |
| `runtime/` | 从旧项目根迁移的运行时状态（不入 git） |

## 本地工具链

- JDK: `D:\java\jdk-21_windows-x64_bin\jdk-21.0.8`
- Node: `v22.19.0`
- npm: `11.13.0`
- 源码项目: `D:\mc\ZFF MC Agent Development\development\src`
- 源码项目依赖（本地复制）: `development/src/node_modules`

HeadlessMC 默认路径已更新为：

```text
ZFF_HMC_EXE=D:\mc\ZFF MC Agent Development\test\test_env\tools\headlessmc-mcp\headlessmc-mcp-windows-x64.exe
ZFF_HMC_HOME=D:\mc\ZFF MC Agent Development\test\test_env\tools\hmc-home
```

## 测试

```powershell
cd D:\mc\ZFF MC Agent Development\development\src
node test/run-all.mjs
```

测试证据、命令和结果写入 `test/test_log/Ph12/`。

## 约束

- 不提交 Minecraft 实例、账号凭据、token、世界存档和大型运行时目录。
- 迁移的归档目录只作本机回溯使用；需要清理时可以删除，不应当成为构建或运行的依赖。
- 缺失工具链或测试环境时先向用户确认，不擅自安装或升级。
