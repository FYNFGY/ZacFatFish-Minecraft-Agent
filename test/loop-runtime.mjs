#!/usr/bin/env node
/**
 * Unit test for the new execute -> observe -> decide loop.
 * No game client needed: the fake runtime returns the same envelope shapes.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'

import { LoopRuntime } from '../src/plugin/zff-mc/src/loop/loop-runtime.mjs'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-loop-'))
fs.mkdirSync(path.join(tmp, '.zff'), { recursive: true })
fs.writeFileSync(path.join(tmp, '.zff', 'observe.mjs'), 'export default async function ({ call }) { return { thirst: await call("thirst_query", {}) } }\n')
const calls = []
let invCount = 1
const fake = {
  async invoke (name, args = {}) {
    calls.push([name, args])
    if (name === 'get_state' && args.delayMs) await new Promise((r) => setTimeout(r, args.delayMs))
    if (name === 'get_state') return { ok: true, value: { player: { health: 20, food: 18, saturation: 5, inventory: { usedSlots: 2, freeSlots: 34 } } } }
    if (name === 'query_env_info') return { ok: true, value: { weather: 'clear', gameTime: 1000 } }
    if (name === 'scan_surface') return { ok: true, value: { surface: ['stone'] } }
    if (name === 'query_entities') return { ok: true, value: { entities: [{ id: 1, type: 'minecraft:item', item: { id: 'minecraft:coal', count: 1 }, pos: [1, 2, 3] }] } }
    if (name === 'mine_block') { invCount = 2; return { ok: true, value: { ok: true } } }
    if (name === 'dig_shaft') return { ok: true, value: { ok: true, jobId: 'j-shaft', state: 'queued' } }
    if (name === 'inventory_slots') return { ok: true, value: { slots: [{ id: 'stone', count: invCount }], selected: 0 } }
    if (name === 'reachable_synthese') return { ok: true, value: { grid: ['o'], legend: { o: 'reachable' } } }
    if (name === 'wait_events') return { ok: true, value: { events: [], infoTxt: [] } }
    if (name === 'job_cancel') return { ok: true, value: { ok: true, jobId: args.jobId } }
    if (name === 'thirst_query') return { ok: true, value: { level: 7 } }
    if (name === 'path_to') return { ok: true, value: { ok: true, jobId: 'j-test', state: 'running' } }
    if (name === 'container_move') {
      await new Promise((r) => setTimeout(r, 80))
      return { ok: true, value: { ok: true, verified: true, moved: 1 } }
    }
    return { ok: true, value: { ok: true } }
  },
}

const loop = new LoopRuntime({ runtime: fake, workspace: tmp, sessionId: 's-test', now: () => 1 })
try {
  await loop.observation.refresh()
  const p = await loop.invoke({ name: 'get_state' }, { compact: true })
  assert.equal(p.ok, true)
  assert.ok(p.taskId)
  assert.equal(p.health, 20)
  assert.equal(p.food, 18)
  assert.equal(p.observation.health, 20)
  assert.equal(p.observation.food, 18)
  assert.equal(p.observation.weather, 'clear')
  assert.equal(p.extendable.thirst.level, 7)
  assert.ok(Array.isArray(p.observation.entities))
  assert.ok(Array.isArray(p.observation.inventory.slots))
  assert.ok(p.stateSnapshot)
  assert.equal(p.stateSnapshot.hp, 20)
  assert.ok(p.player, 'top-level player missing')
  assert.equal(p.player.health, 20)
  assert.equal(p.player.alive, null)
  assert.ok(p.delta && p.delta.inventory)

  // A perception call that takes longer than the old 25ms race must still
  // return the canonical envelope (not a bare task-status object).
  const slowState = await loop.invoke({ name: 'get_state' }, { delayMs: 80 })
  assert.ok(slowState.stateSnapshot, 'slow perception lost stateSnapshot')
  assert.ok(slowState.player, 'slow perception lost player')
  assert.ok(slowState.lastAction !== undefined, 'slow perception lost lastAction')

  const mine = await loop.invoke({ name: 'mine_block' }, { x: 1, y: 2, z: 3 })
  assert.ok(mine.delta, 'mining response has delta')
  assert.ok(mine.delta.drops, 'mining response has drops')
  assert.equal(mine.delta.drops.none, false)
  assert.equal(mine.delta.drops.items[0].id, 'minecraft:coal')
  assert.equal(mine.delta.inventory.changed, true)
  assert.ok(mine.delta.inventory.added.some((x) => x.id === 'stone'))

  const q = await loop.invoke({ name: 'query_entities' }, { radius: 16 })
  assert.ok(Array.isArray(q.entities))
  assert.equal(q.entities[0].type, 'minecraft:item')

  const next = await loop.invoke({ name: 'get_state' }, { compact: true })
  assert.equal(next.lastAction.tool, 'mine_block')
  assert.equal(next.lastAction.drops.none, false)
  assert.equal(next.lastAction.drops.items[0].id, 'minecraft:coal')

  const ate = await loop.invoke({ name: 'eat' }, {})
  assert.ok(ate.player, 'eat response needs player state')
  assert.equal(ate.player.food, 18)
  assert.equal(ate.lastAction.tool, 'eat')

  const pending = await loop.invoke({ name: 'dig_shaft' }, { level: 50 })
  assert.equal(pending.delta.drops.pending, true)
  assert.equal(pending.delta.drops.none, null)

  const a = await loop.invoke({ name: 'path_to' }, { x: 1, y: 2, z: 3 })
  assert.ok(a.taskId)
  assert.equal(a.jobId, 'j-test')
  const st = await loop.rootTool('task_status', { taskId: a.taskId })
  assert.equal(st.ok, true)
  assert.equal(st.jobId, 'j-test')
  const cancelled = await loop.rootTool('task_cancel', { taskId: a.taskId })
  assert.equal(cancelled.ok, true)

  const cmStart = Date.now()
  const cm = await loop.invoke({ name: 'container_move' }, { fromSlot: 0, toSlot: 1 })
  assert.equal(cm.state, 'done')
  assert.ok(cm.value?.verified === true || cm.result?.verified === true, 'container_move must return the verified result')
  assert.ok(Date.now() - cmStart >= 70, 'container_move must not return after the old 25 ms action race')

  const w = await loop.rootTool('wait_event', { timeoutSeconds: 0 })
  assert.equal(w.ok, true)
  assert.ok(Array.isArray(w.events))

  const script = await loop.rootTool('run_script', { script: 'const s = await call("get_state", {}); log(s.player.health); return s.player.health' })
  assert.ok(script.taskId)
  // wait for the script task
  for (let i = 0; i < 40; i++) {
    const s = await loop.rootTool('task_status', { taskId: script.taskId })
    if (s.state === 'done') {
      assert.equal(s.result.result, 20)
      assert.deepEqual(s.result.logs, ['20'])
      break
    }
    await new Promise((r) => setTimeout(r, 10))
  }

  const slow = await loop.rootTool('run_script', { script: 'await sleep(250); return 1' })
  await new Promise((r) => setTimeout(r, 40))
  await loop.rootTool('task_suspend', { taskId: slow.taskId })
  await new Promise((r) => setTimeout(r, 80))
  assert.notEqual((await loop.rootTool('task_status', { taskId: slow.taskId })).state, 'done')
  await loop.rootTool('task_resume', { taskId: slow.taskId })
  for (let i = 0; i < 50; i++) {
    const s = await loop.rootTool('task_status', { taskId: slow.taskId })
    if (s.state === 'done') { assert.equal(s.result.result, 1); break }
    await new Promise((r) => setTimeout(r, 10))
  }

  await loop.memory.write('goal: test memory')
  const mem = await loop.rootTool('memory_read', {})
  assert.equal(mem.ok, true)
  assert.ok(mem.content.includes('goal: test memory'))
  assert.equal(fs.existsSync(path.join(tmp, '.zff', 'sessions', 's-test.md')), true)
  console.log('loop runtime OK:', p.taskId, a.taskId, script.taskId, 'calls=', calls.length)
} finally {
  loop.stop()
  fs.rmSync(tmp, { recursive: true, force: true })
}
