#!/usr/bin/env node
/** Real combat/self-defense test against natural hostiles in a survival world. */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createToolRuntime } from '../../zff-mc/src/tool-core/runtime.mjs'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const STATE_DIR = 'D:\\mc\\zff-m1-state'
const OUT = path.join(ROOT, 'evidence', 'combat')
const rt = createToolRuntime({ workspace: ROOT, stateDir: STATE_DIR })
await rt.init()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
const call = async (tool, args = {}, ms = 20_000) => {
  console.error(`[combat] ${tool}`)
  const r = await Promise.race([
    rt.invoke(tool, args, {}),
    sleep(ms).then(() => ({ ok: false, timeout: true, error: { error: 'test_timeout', message: `no response in ${ms}ms` }, value: null })),
  ])
  results.push({ tool, args, ok: r.ok, error: r.error || null, value: r.value || null })
  return r
}
const job = async (id, ms = 45_000) => {
  const end = Date.now() + ms
  let last = null
  while (Date.now() < end) {
    last = (await call('job_status', { jobId: id }, 5000)).value
    if (['done', 'failed', 'cancelled'].includes(last?.state)) return last
    await sleep(500)
  }
  try { await call('job_cancel', { jobId: id }, 3000) } catch { /* ignore */ }
  return { ...(last || {}), state: 'cancelled', reason: 'test_timeout' }
}
const entities = async (radius = 20) => (await call('query_entities', { radius, limit: 50 }, 5000)).value?.entities || []
const state = async () => (await call('get_state', { compact: true }, 5000)).value

let st = await state()
let ents = await entities(20)
const hostiles = ents.filter((e) => ['minecraft:zombie', 'minecraft:skeleton', 'minecraft:creeper', 'minecraft:spider', 'minecraft:enderman'].includes(e.type))
const spider = hostiles.find((e) => e.type === 'minecraft:spider')
const skeleton = hostiles.find((e) => e.type === 'minecraft:skeleton')
let target = spider || skeleton || hostiles[0]
if (!target) {
  const wide = (await call('query_entities', { radius: 64, limit: 100 }, 5000)).value?.entities || []
  const candidates = wide.filter((e) => ['minecraft:zombie', 'minecraft:skeleton', 'minecraft:creeper', 'minecraft:spider', 'minecraft:enderman'].includes(e.type))
  const nearest = candidates.sort((a, b) => a.distance - b.distance)[0]
  if (nearest) {
    const go = await call('path_to', { x: Math.floor(nearest.x), y: Math.floor(nearest.y), z: Math.floor(nearest.z), range: 5, timeoutSeconds: 120 }, 5000)
    if (go.value?.jobId) await job(go.value.jobId, 120000)
    target = nearest
  }
}

await call('self_protect', { enabled: true })
await call('combat_status', {})
await call('bow_probe', {})
if (target) { const tr = await call('track_entity', { entityId: target.id, ticks: 20, timeoutSeconds: 10 }, 5000); if (tr.value?.jobId) await job(tr.value.jobId, 15000) }
const watch = await call('watch_damage', { timeoutSeconds: 30 }, 5000)

if (target) {
  const attack = await call('combat_attack', { entityId: target.id, weapon: 'auto', timeoutSeconds: 40 }, 5000)
  if (attack.value?.jobId) await job(attack.value.jobId, 45_000)
  st = await state()
  ents = await entities(20)
}

// A second, auto-acquired target exercises the 16-block targeter.
const near = (await entities(16)).filter((e) => ['minecraft:zombie', 'minecraft:skeleton', 'minecraft:creeper', 'minecraft:spider', 'minecraft:enderman'].includes(e.type))
if (near.length) {
  const auto = await call('combat_auto', { maxTargets: 1, timeoutSeconds: 30 }, 5000)
  const autoJob = auto.value?.jobId || auto.value?.started?.[0]?.jobId
  if (autoJob) await job(autoJob, 40000)
  st = await state()
}

// Close-range auto targeter with the wooden sword, if a hostile remains.
const close = await call('kill_target_close', { timeoutSeconds: 25 }, 5000)
if (close.value?.jobId) await job(close.value.jobId, 30000)

// Far target with the bow (kit has bow + 64 arrows).
const far = await call('kill_target_far', { timeoutSeconds: 12 }, 5000)
if (far.value?.jobId) await job(far.value.jobId, 15_000)

// Escape/self-protection after combat.
await call('escape', { threshold: 1, timeoutSeconds: 15 }, 5000)
await sleep(500)
await call('self_protect', { enabled: false })
await call('damage_log', { limit: 20 })
await call('auto_respawn', {})
const watchStatus = watch.value?.jobId ? await job(watch.value.jobId, 3000) : null
st = await state()

const evidence = {
  generatedAt: new Date().toISOString(),
  world: { save: 'New World', difficulty: st?.world?.difficulty, gameMode: st?.player?.gameMode, night: st?.world?.isDay === false },
  initialTarget: target || null,
  final: {
    health: st?.player?.health,
    food: st?.player?.food,
    dead: st?.player?.alive === false,
    position: [st?.player?.x, st?.player?.y, st?.player?.z],
    hostiles: st?.world?.monsters || null,
  },
  watchStatus,
  results,
}
fs.mkdirSync(OUT, { recursive: true })
fs.writeFileSync(path.join(OUT, 'combat-live.json'), JSON.stringify(evidence, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({ initialTarget: target?.type || null, final: evidence.final, tools: results.length }, null, 2))
