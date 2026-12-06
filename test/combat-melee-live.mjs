#!/usr/bin/env node
/** Melee/ranged/self-defense live test with a survival test kit. */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createToolRuntime } from '../../zff-mc/src/tool-core/runtime.mjs'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const OUT = path.join(ROOT, 'evidence', 'combat')
const rt = createToolRuntime({ workspace: ROOT, stateDir: 'D:\\mc\\zff-m1-state' })
await rt.init()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
const call = async (tool, args = {}, ms = 10_000) => {
  console.error(`[melee] ${tool}`)
  const r = await Promise.race([
    rt.invoke(tool, args, {}),
    sleep(ms).then(() => ({ ok: false, timeout: true, error: { error: 'test_timeout' }, value: null })),
  ])
  results.push({ tool, args, ok: r.ok, error: r.error || null, value: r.value || null })
  return r
}
const job = async (id, ms = 40_000) => {
  const end = Date.now() + ms
  let last = null
  while (Date.now() < end) {
    last = (await call('job_status', { jobId: id }, 4000)).value
    if (['done', 'failed', 'cancelled'].includes(last?.state)) return last
    await sleep(400)
  }
  await call('job_cancel', { jobId: id }, 3000)
  return { ...(last || {}), state: 'cancelled', reason: 'test_timeout' }
}
const entities = async (radius = 20) => (await call('query_entities', { radius, limit: 80 }, 5000)).value?.entities || []
const hostileTypes = new Set(['minecraft:zombie', 'minecraft:skeleton', 'minecraft:creeper', 'minecraft:spider', 'minecraft:enderman'])
const hostiles = (await entities(20)).filter((e) => hostileTypes.has(e.type))
const zombie = hostiles.find((e) => e.type === 'minecraft:zombie')
const skeleton = hostiles.find((e) => e.type === 'minecraft:skeleton')
const target = zombie || skeleton || hostiles[0]

const out = { generatedAt: new Date().toISOString(), target, before: null, after: {}, jobs: {} }
out.before = (await call('get_state', { compact: true })).value?.player || null

await call('self_protect', { enabled: true })
await call('combat_status', {})
await call('bow_probe', {})
if (target) {
  const tr = await call('track_entity', { entityId: target.id, ticks: 20, timeoutSeconds: 10 })
  if (tr.value?.jobId) out.jobs.track = await job(tr.value.jobId, 15_000)
}
const watch = await call('watch_damage', { timeoutSeconds: 20 }, 3000)

if (target) {
  const attack = await call('combat_attack', { entityId: target.id, weapon: 'minecraft:wooden_sword', timeoutSeconds: 30 })
  if (attack.value?.jobId) out.jobs.attack = await job(attack.value.jobId, 35_000)
  out.after.attack = (await call('get_state', { compact: true })).value?.player || null
}

const close = await call('kill_target_close', { weapon: 'minecraft:wooden_sword', timeoutSeconds: 25 })
if (close.value?.jobId) out.jobs.close = await job(close.value.jobId, 30_000)
out.after.close = (await call('get_state', { compact: true })).value?.player || null

const far = await call('kill_target_far', { weapon: 'minecraft:bow', timeoutSeconds: 25 })
if (far.value?.jobId) out.jobs.far = await job(far.value.jobId, 30_000)
out.after.far = (await call('get_state', { compact: true })).value?.player || null

const escape = await call('escape', { threshold: 1, timeoutSeconds: 15 })
if (escape.value?.jobId) out.jobs.escape = await job(escape.value.jobId, 20_000)
await sleep(500)
await call('self_protect', { enabled: false })
await call('damage_log', { limit: 20 })
await call('auto_respawn', {})
if (watch.value?.jobId) out.jobs.watch = await job(watch.value.jobId, 2000)
out.after.final = (await call('get_state', { compact: true })).value?.player || null
out.entitiesAfter = await entities(24)
out.results = results
fs.mkdirSync(OUT, { recursive: true })
fs.writeFileSync(path.join(OUT, 'combat-live.json'), JSON.stringify(out, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({ target: target?.type, jobs: out.jobs, final: out.after.final }, null, 2))
