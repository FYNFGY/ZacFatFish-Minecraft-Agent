# Round 17 真机验证记录

新 Bridge 实例（`version=0.2.0`），通过 Bridge HTTP 直接执行，绕开旧 DSH 插件进程。

## 已验证

- 世界加载：`inWorld=true`，玩家 `DSHDeepSeek`
- `get_state`：真实坐标、血量、游戏模式
- `chatPush`：
  ```json
  {
    "enabled": false,
    "status": "disabled_no_push_url",
    "failed": 0
  }
  ```
- `mine_block` 挖脚下方块：
  - 自动侧移后成功
  - `results[0].result = "ok"`
- `tower blocks=1 item=minecraft:dirt`：
  ```json
  {
    "placed": 1,
    "rise": 1.0,
    "startY": 91.0,
    "y": 92.0
  }
  ```
- `craft minecraft:oak_planks count=4`：
  ```json
  {"item":"minecraft:oak_planks","made":4}
  ```
- `batch` 放置 2 个方块：
  ```json
  {"total":2,"verifiedOk":2,"placed":2,"failed":0,"errors":[]}
  ```
- `resync`：
  ```json
  {
    "scope": "client",
    "clientSnapshotOnly": true,
    "serverResync": false,
    "requiresRelog": true
  }
  ```
- `dig_shaft up` 首次真机失败：
  ```text
  could not place a step block at 1000,92,1003 after 3 attempts with minecraft:dirt
  ```
  原因是台阶在 3 格外，`useItemOn` 在边缘距离失败。已新增放置前走近逻辑，待新 jar 重测。

## 待验证

- 新 `DigJob` 走近后放台阶
- `branch_mine`
- `collect_item` 有目标掉落物
- DSH 重启后的 native lossless

## 注意

- 当前 DSH 仍是旧插件，native `zff__get_state` 可能继续报 `value is not lossless JSON`
- 之后切换世界时游戏因 Sable 原生库 `AccessDeniedException` 崩溃，与本项目无关
