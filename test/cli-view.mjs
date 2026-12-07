import assert from 'node:assert/strict'
import { buildCliView } from '../src/plugin/zff-mc/src/plugin/cli-view.mjs'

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
for (const forbidden of ['stateSnapshot', 'scanSurface', 'reachability', 'entities', 'inventoryDetail', 'result']) {
  assert.ok(!text.includes(forbidden), `forbidden field leaked: ${forbidden}`)
}

const failedJob = buildCliView({
  ok: true, tool: 'mine_block', jobId: 'j-failed', jobState: 'done',
  raw: { jobId: 'j-failed', result: { state: 'failed', error: 'no_progress' } },
})
assert.equal(failedJob.ok, false)
assert.equal(failedJob.state, 'failed')

const error = buildCliView({ ok: false, tool: 'path_to', error: 'lava_risk', message: 'lava below' })
assert.equal(error.ok, false)
assert.equal(error.error, 'lava_risk')
assert.equal(error.player, null)
assert.equal(error.inventory, null)
assert.ok(JSON.stringify(error).length < 512)

console.log('CLI view OK: player/inventory/infoTxt only, <2 KB')
