import assert from 'node:assert/strict'
import { buildCliView, buildPlayerView } from '../src/plugin/zff-mc/src/plugin/cli-view.mjs'

const huge = {
  ok: true,
  player: {
    x: 338, y: 73.5, z: -23.1, health: 20, food: 20,
    inventory: { usedSlots: 4, freeSlots: 32 },
  },
  stateSnapshot: {
    player: { x: 1, y: 2, z: 3 },
    scanSurface: Array.from({ length: 260 }, (_, i) => ({ x: i, z: i, block: 'minecraft:stone' })),
    reachability: Array.from({ length: 225 }, (_, i) => ({ dx: i, dz: i })),
    entities: Array.from({ length: 100 }, (_, i) => ({ id: 'minecraft:zombie', i })),
  },
  scanSurface: Array.from({ length: 5000 }, (_, i) => ({ x: i, block: 'minecraft:stone' })),
  reachability: Array.from({ length: 225 }, (_, i) => ({ i })),
  inventoryDetail: { slots: Array.from({ length: 36 }, () => ({ id: 'minecraft:stone', count: 64 })) },
  infoTxt: ['low health', 'inventory full'],
}

const view = buildCliView({ ok: true, tool: 'collect_item', jobId: 'j-1-abc', jobState: 'done', raw: huge })
const text = JSON.stringify(view)
assert.ok(text.length < 2048, `view too large: ${text.length}`)
assert.equal(view.player.x, 338)
assert.equal(view.player.health, 20)
assert.equal(view.inventory.usedSlots, 4)
assert.equal(view.inventory.freeSlots, 32)
assert.equal(view.inventory.full, false)
assert.equal(view.inventory.fullness, 0.11)
assert.deepEqual(view.infoTxt, ['low health', 'inventory full'])
assert.equal(view.jobId, 'j-1-abc')
assert.equal(view.state, 'done')
for (const forbidden of ['stateSnapshot', 'scanSurface', 'reachability', 'inventoryDetail']) {
  assert.ok(!text.includes(forbidden), `forbidden field leaked: ${forbidden}`)
}
assert.equal(view.result ?? null, null)

const failedJob = buildCliView({
  ok: true, tool: 'mine_block', jobId: 'j-failed', jobState: 'done',
  raw: { jobId: 'j-failed', result: { state: 'failed', error: 'no_progress', message: 'no progress after 36 ticks', metrics: { blocksMined: 0 } } },
})
assert.equal(failedJob.ok, false)
assert.equal(failedJob.state, 'failed')
assert.equal(failedJob.result.error, 'no_progress')
assert.equal(failedJob.result.metrics.blocksMined, 0)

const crafted = buildCliView({
  ok: false, tool: 'craft', jobId: 'j-craft', jobState: 'failed',
  raw: {
    result: {
      state: 'failed', error: 'unsupported', message: 'this recipe needs a crafting table',
      metrics: { recipe: 0, made: 0 }, result: { recipe: 'diamond_pickaxe', made: 0 },
    },
  },
})
assert.equal(crafted.result.error, 'unsupported')
assert.equal(crafted.result.metrics.made, 0)
assert.match(crafted.result.message, /crafting table/)

const fresh = buildCliView({
  ok: true, tool: 'walk_to', jobId: 'j-move', jobState: 'done',
  raw: { player: { x: 1, y: 2, z: 3 }, result: { state: 'done' } },
  playerState: { player: { x: 9, y: 8, z: 7, health: 20 } },
  freshPlayerOnly: true,
})
assert.equal(fresh.player.x, 9)
assert.equal(fresh.player.y, 8)
assert.equal(fresh.state, 'done')

const nestedFresh = buildCliView({
  ok: true, tool: 'walk_to', jobId: 'j-move2', jobState: 'done',
  raw: { player: { x: 1, y: 2, z: 3 }, result: { state: 'done' } },
  playerState: { player: { x: 1, y: 2, z: 3 }, result: { player: { x: 12, y: 13, z: 14, health: 20 } } },
  freshPlayerOnly: true,
})
assert.equal(nestedFresh.player.x, 12)
assert.equal(nestedFresh.player.y, 13)

const error = buildCliView({ ok: false, tool: 'path_to', error: 'lava_risk', message: 'lava below' })
assert.equal(error.ok, false)
assert.equal(error.error, 'lava_risk')
assert.equal(error.player, null)
assert.equal(error.inventory, null)
assert.ok(JSON.stringify(error).length < 512)

const playerOnly = buildPlayerView({
  ok: true, tool: 'scan_area',
  raw: { ...huge, result: { blocks: [{ x: 1, z: 2 }], scanned: 1 } },
  playerState: { player: { x: 9, y: 8, z: 7, health: 20, food: 18 }, inventory: { usedSlots: 2, freeSlots: 34, items: [{ id: 'minecraft:stone', count: 3 }] } },
  freshPlayerOnly: true,
})
assert.equal(playerOnly.ok, true)
assert.equal(playerOnly.player.x, 9)
assert.equal(playerOnly.player.food, 18)
assert.equal(playerOnly.inventory.usedSlots, 2)
assert.equal(playerOnly.inventory.full, false)
assert.ok(!('items' in playerOnly.inventory), 'player-only inventory must not list items')
assert.equal(playerOnly.result.scanned, 1, 'tool-specific result must be present')
assert.deepEqual(Object.keys(playerOnly).sort(), ['inventory', 'ok', 'player', 'result', 'tool'])
const playerOnlyText = JSON.stringify(playerOnly)
for (const forbidden of ['infoTxt', 'stateSnapshot', 'scanSurface', 'reachability', 'inventoryDetail']) {
  assert.ok(!playerOnlyText.includes(forbidden), `player-only field leaked: ${forbidden}`)
}
assert.ok(playerOnlyText.length < 512, `player-only view too large: ${playerOnlyText.length}`)

const fullInventory = buildPlayerView({
  ok: true, tool: 'get_state',
  playerState: { player: { x: 0, y: 64, z: 0, health: 20, food: 20 }, inventory: { used: 36, total: 36, freeSlots: 0 } },
})
assert.equal(fullInventory.inventory.full, true)
assert.equal(fullInventory.inventory.fullness, 1)
assert.equal(fullInventory.inventory.usedSlots, 36)

const containerMove = buildPlayerView({
  ok: true, tool: 'container_move',
  raw: {
    ok: true,
    before: { from: { index: 32, containerSlot: 2, item: { id: 'minecraft:log', count: 2 } }, to: { index: 1, containerSlot: 1 } },
    immediate: { slots: [{ index: 0, containerSlot: 0, playerInventory: false, item: { id: 'minecraft:raw_iron', count: 6 } }] },
    after: { slots: [{ index: 0, containerSlot: 0, playerInventory: false, item: { id: 'minecraft:raw_iron', count: 6 } }] },
    changed: [], moved: 0, verified: false,
    warning: 'the client did not observe the expected slot change; the server may have rejected the click',
  },
  playerState: { player: { x: 0, y: 40, z: 0, health: 15, food: 16 }, inventory: { used: 31, total: 36 } },
})
assert.equal(containerMove.ok, false)
assert.equal(containerMove.error, 'container_move_unverified')
assert.equal(containerMove.result.moved, 0)
assert.equal(containerMove.result.verified, false)
assert.equal(containerMove.result.from.count, 2)
assert.deepEqual(containerMove.result.playerInventory, [])
assert.deepEqual(containerMove.result.container_opened, [
  { index: 0, id: 'minecraft:raw_iron', count: 6 },
])
assert.ok(!JSON.stringify(containerMove).includes('slots'), 'container slot arrays must not leak')
assert.ok(JSON.stringify(containerMove).length < 800, `container view too large: ${JSON.stringify(containerMove).length}`)

const inventorySlots = buildPlayerView({
  ok: true, tool: 'inventory_slots',
  raw: {
    selectedSlot: 2,
    slots: [
      { invSlot: 0, id: 'minecraft:stone_pickaxe', count: 1, name: 'Pioche', maxStackSize: 1 },
      { invSlot: 1, id: 'minecraft:air', count: 0 },
      { invSlot: 2, id: 'minecraft:cobblestone', count: 64, name: 'Pierres', maxStackSize: 64 },
    ],
  },
  playerState: { player: { x: 1, y: 2, z: 3, health: 20, food: 20 }, inventory: { used: 2, total: 36 } },
})
assert.deepEqual(inventorySlots.result.playerInventory, [
  { index: 0, id: 'minecraft:stone_pickaxe', count: 1 },
  { index: 2, id: 'minecraft:cobblestone', count: 64 },
])
assert.ok(!JSON.stringify(inventorySlots).includes('Pioche'), 'item names must not leak')
assert.ok(!JSON.stringify(inventorySlots).includes('maxStackSize'), 'item metadata must not leak')

const containerRead = buildPlayerView({
  ok: true, tool: 'container_read',
  raw: {
    slots: [
      { index: 0, containerSlot: 0, playerInventory: false, item: { id: 'minecraft:raw_iron', count: 6 } },
      { index: 3, containerSlot: 9, playerInventory: true, item: { id: 'minecraft:cobblestone', count: 64 } },
      { index: 4, containerSlot: 10, playerInventory: true, item: { id: 'minecraft:air', count: 0 } },
    ],
  },
  playerState: { player: { x: 1, y: 2, z: 3, health: 20, food: 20 }, inventory: { used: 1, total: 36 } },
})
assert.deepEqual(containerRead.result.playerInventory, [{ index: 3, id: 'minecraft:cobblestone', count: 64 }])
assert.deepEqual(containerRead.result.container_opened, [{ index: 0, id: 'minecraft:raw_iron', count: 6 }])
assert.deepEqual(Object.keys(containerRead.result).sort(), ['container_opened', 'playerInventory'])

console.log('CLI view OK: player-only game view / compact control view')
