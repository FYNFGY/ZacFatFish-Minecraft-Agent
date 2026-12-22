import assert from 'node:assert/strict'
import { buildCliView, buildPlayerView } from '../src/plugin/zff-mc/src/plugin/cli-view.mjs'

const player = {
  name: 'DSHDeepSeek',
  x: 1.234, y: 64, z: -2.345,
  health: 20, maxHealth: 20, food: 16, saturation: 0,
  air: 300, maxAir: 300,
  alive: true, onGround: true, inWater: false, underWater: false, sleeping: false,
  dimension: 'minecraft:overworld', gameMode: 'survival', selectedSlot: 2,
  openness: 0.34,
}

const base = buildPlayerView({
  ok: true,
  tool: 'get_state',
  playerState: {
    player,
    inventory: {
      used: 2,
      total: 36,
      freeSlots: 34,
      slots: [
        { invSlot: 0, id: 'minecraft:stone_pickaxe', count: 1, maxDamage: 131, damage: 130 },
        { invSlot: 2, id: 'minecraft:cobblestone', count: 64 },
      ],
    },
    observation: {
      entities: [
        { id: 'minecraft:zombie', life: 20, position: [2.5, 64, -3.2] },
        { id: 'minecraft:cow', health: 10, pos: [8, 63, 2] },
      ],
    },
  },
})

assert.equal(base.tool, 'get_state')
assert.equal(base.ok, 1)
assert.equal(base.dimension, 'minecraft:overworld')
assert.equal(base.result, undefined, 'get_state must not duplicate a result inventory')
assert.deepEqual(Object.fromEntries(base.state), {
  health: 20, maxHealth: 20, food: 16, saturation: 0, air: 300, maxAir: 300,
  x: 1.23, y: 64, z: -2.35, selectedSlot: 2,
  alive: 1, onGround: 1, inWater: 0, underWater: 0, sleeping: 0, openness: 0.34,
})
assert.deepEqual(base.inventory.slots, [
  { index: 0, id: 'minecraft:stone_pickaxe', count: 1, durability: 1 },
  { index: 2, id: 'minecraft:cobblestone', count: 64 },
])
assert.equal(base.inventory.used, 2)
assert.equal(base.inventory.full, 0)
assert.deepEqual(base.observation.entities, [
  { id: 'minecraft:zombie', life: 20, position: [2.5, 64, -3.2] },
  { id: 'minecraft:cow', life: 10, position: [8, 63, 2] },
])
assert.ok(!JSON.stringify(base).includes('componentPreview'))
assert.ok(!JSON.stringify(base).includes('maxStackSize'))

const container = buildPlayerView({
  ok: true,
  tool: 'container_open',
  raw: {
    result: {
      slotCount: 39,
      carried: { id: 'minecraft:air', count: 0 },
      title: 'Fourneau',
      menuClass: 'net.minecraft.world.inventory.FurnaceMenu',
      containerId: 13,
      slots: [
        { index: 0, playerInventory: false, item: { id: 'minecraft:raw_iron', count: 6 } },
        { index: 3, playerInventory: true, item: { id: 'minecraft:cobblestone', count: 64 } },
        { index: 4, playerInventory: false, item: { id: 'minecraft:air', count: 0 } },
      ],
      truncated: false,
    },
  },
  playerState: { player, inventory: { used: 1, total: 36 } },
})
assert.deepEqual(container.result, {
  slotCount: 39,
  carried: { id: 'minecraft:air', count: 0 },
  container_opened: [{ index: 0, id: 'minecraft:raw_iron', count: 6 }],
  truncated: 0,
})
for (const forbidden of ['title', 'menuClass', 'containerId', 'slots', 'playerInventory']) {
  assert.ok(!JSON.stringify(container.result).includes(forbidden), `container leaked ${forbidden}`)
}

const move = buildPlayerView({
  ok: true,
  tool: 'container_move',
  raw: { ok: true, moved: 0, verified: false, before: { from: { index: 32, item: { id: 'minecraft:log', count: 2 } } }, after: { slots: [] } },
  playerState: { player, inventory: { used: 1, total: 36 } },
})
assert.deepEqual(move.result, { success: 0 })

const inv = buildPlayerView({
  ok: true,
  tool: 'inventory_slots',
  raw: { result: { slots: [
    { invSlot: 0, id: 'minecraft:stone_pickaxe', count: 1, maxDamage: 131, damage: 130 },
    { invSlot: 1, id: 'minecraft:air', count: 0 },
    { invSlot: 2, id: 'minecraft:cobblestone', count: 64 },
  ] } },
  playerState: { player, inventory: { used: 2, total: 36 } },
})
assert.deepEqual(inv.result, { playerInventory: [
  { index: 0, id: 'minecraft:stone_pickaxe', count: 1, durability: 1 },
  { index: 2, id: 'minecraft:cobblestone', count: 64 },
] })

const craft = buildPlayerView({
  ok: true,
  tool: 'craft',
  raw: { result: { success: true, items: [{ index: 12, id: 'minecraft:stone_pickaxe', count: 1 }] } },
  playerState: { player, inventory: { used: 3, total: 36 } },
})
assert.deepEqual(craft.result, { success: 1, item: { index: 12, id: 'minecraft:stone_pickaxe', count: 1 } })

const place = buildPlayerView({
  ok: true, tool: 'place_block',
  raw: { result: { success: true, block: 'minecraft:stone' } },
  playerState: { player, inventory: { used: 1, total: 36 } },
})
assert.deepEqual(place.result, { success: 1 })

const moved = buildPlayerView({
  ok: true, tool: 'path_to',
  raw: { result: { success: true, state: 'done', distanceLeft: 0.7, inventory: {}, entities: [] } },
  playerState: { player, inventory: { used: 1, total: 36 } },
})
assert.deepEqual(moved.result, { success: 1, state: 'done', distanceLeft: 0.7 })
assert.ok(!JSON.stringify(moved.result).includes('inventory'))
assert.ok(!JSON.stringify(moved.result).includes('entities'))

const failed = buildPlayerView({
  ok: false, tool: 'path_to',
  raw: { result: { success: false, state: 'failed', error: 'no_progress' } },
  playerState: { player, inventory: { used: 1, total: 36 } },
})
assert.equal(failed.ok, 0)
assert.equal(failed.result.success, 0)
assert.equal(failed.result.state, 'failed')

const control = buildCliView({
  ok: true, tool: 'status',
  playerState: { player, inventory: { used: 1, total: 36 } },
  connection: { id: 'x', port: 1, inWorld: true },
})
assert.equal(control.player.health, 20)
assert.equal(control.connection.inWorld, true)

const empty = buildPlayerView({ ok: true, tool: 'get_state', playerState: { player: null } })
assert.deepEqual(empty.state, [])
assert.equal(empty.inventory, null)

const layer = buildPlayerView({
  ok: true, tool: 'query_layer',
  raw: {
    ok: true, y: -40, origin: [-89, -29],
    ids: [
      ['minecraft:deepslate', 'minecraft:deepslate', 'minecraft:air'],
      ['minecraft:tuff', 'minecraft:iron_ore', 'minecraft:air'],
    ],
  },
  playerState: { player, inventory: { used: 1, total: 36 } },
})
assert.equal(layer.result.y, -40)
assert.deepEqual(layer.result.origin, [-89, -29])
assert.deepEqual(layer.result.map, ['DD.', 'TI.'])
assert.match(layer.result.legend, /D=deepslate/)
assert.match(layer.result.legend, /T=tuff/)
assert.ok(!JSON.stringify(layer).includes('ids'), 'raw ids must not leak')

console.log('CLI view OK: state pairs / one inventory / triples / per-tool result')
