# Tool source layout

每个游戏工具一个源文件。`tools.mjs` 只做聚合，不再承载实现。

## 两类

| 目录 | 规则 |
|---|---|
| `standalone/` | 只使用 Bridge RPC 和基础 schema/context，不调用其它工具，不依赖共享 helper |
| `dependent/` | 使用 `_context.mjs` 中的共享 helper、等待 job、别名/编排或跨工具流程 |

## 模组特化

模组目录同样各自分 `standalone/` 与 `dependent/`：

```text
mods/
├─ create/
│  ├─ standalone/   6 个：create_action / create_probe / create_scroll / schematic_list / schematicannon_print / schematicannon_status
│  └─ dependent/    4 个：schematic_download / schematic_info / schematic_search / schematicannon_load
├─ jei/
│  ├─ standalone/   2 个：craft / recipe_lookup
│  └─ dependent/    0
├─ serene/
│  ├─ standalone/   1 个：query_env_info
│  └─ dependent/    0
└─ xaero/
   ├─ standalone/   1 个：query_xaero_map
   └─ dependent/    0
```

空的 `dependent/` 保留 README 占位，保证每个模组文件夹都有两类。

## 共享部分

- `_context.mjs`：把 `store`、`memory`、`hub`、`cr`、`interrupts`、schema、job helpers 等注入到每个工具；
- `index.mjs`：按原注册顺序导入 135 个工具；
- `../tools.mjs`：仅导出 `TOOL_COUNT` 和 `registerTools()`。

## 统计

- standalone：97
- dependent：24
- mods：14
- 总计：135
