# AI 玩家手册（CLI 版）

## 唯一入口

只使用发布包：

```powershell
bin\zff-client.exe -- --workspace <workspace>
```

不要用 `node src/client/cli.mjs`，不要 import SDK，不要直接 HTTP，不要写 `.mjs` 编排脚本。

## 每轮循环

1. 读响应顶部的 `player` / `alive` / `stateSnapshot`。
2. 先确认 `alive:true`，再决定动作。
3. 一个移动目标一条命令；`call` 默认等待完成。
4. 读 `delta`、`lastAction`、`error`，不要靠猜。
5. 阻塞/超时就停，重新探测，不要连续硬顶。

## 状态

所有工具响应都带玩家状态：

```json
{
  "player": {"health": 20, "maxHp": 20, "food": 18, "saturation": 5,
             "x": 0, "y": 64, "z": 0, "dimension": "minecraft:overworld",
             "gameMode": "survival", "alive": true, "dead": false},
  "alive": true,
  "stateSnapshot": {"pos": [0,64,0], "hp": 20, "food": 18, "inventory": {}},
  "delta": {"inventory": {"changed": false}},
  "lastAction": {"tool": "eat", "drops": null, "ageMs": 10}
}
```

- 不要只看 `eat` 的 `foodAfter`；看 `player.health/food`。
- 不要每次用 `get_state` 查死亡；读任意响应的 `alive/dead` 或 `wait`。
- `lastAction` 是上一次动作结果；`pending:true` 不是无掉落。

## 移动

移动工具最长 60 秒。3 秒没有显著位移，Bridge 会标记 `no_progress` 并停止。失败后：

1. 停止当前动作。
2. 用 `get_state`/`block_query` 看障碍。
3. 改路线或换目标，不要原参数重试。

## 拾取

`collect_item`/`collect_drops` 路被挡住会 `failed: no_progress`，不会一直向前顶。先停，再定位掉落物或清障。

## 追踪

```json
{"type":"minecraft:pig","ticks":20,"timeoutSeconds":60}
{"item":"minecraft:apple","radius":16,"ticks":20,"timeoutSeconds":60}
{"name":"DeepSeekDSH","ticks":20,"timeoutSeconds":60}
```

`track_entity` 支持玩家/生物/掉落物，返回轨迹、距离、方向。

## 塔

```json
{"blocks":3}
```

需要完整方块地面，快捷栏里有 dirt/cobblestone；`item` 可省略，Bridge 会自动选真实方块。不要用 `tower` 之前拿剑/镐当方块。

## 自卫

`self_protect` 默认开启。10 格内苦力怕：举盾并逃跑；无盾也逃跑。3 秒不动 watchdog 会中止逃跑，必须换路。
