#!/usr/bin/env node
/** Simple-mode wave acceptance: summon a whole wave, kill all, then next wave. */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createToolRuntime } from '../../zff-mc/src/tool-core/runtime.mjs'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const OUT = path.join(ROOT, 'evidence', 'combat')
const rt = createToolRuntime({ workspace: ROOT, stateDir: 'D:\\mc\\zff-m1-state' })
await rt.init()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const call = async (tool, args = {}, ms = 10_000) => {
  const r = await Promise.race([
    rt.invoke(tool, args, {}),
    sleep(ms).then(() => ({ ok: false, timeout: true, value: null, error: { error: 'test_timeout' } })),
  ])
  return r
}
const value = async (tool, args = {}, ms = 10_000) => (await call(tool, args, ms)).value || {}
const waitJob = async (id, ms = 60_000) => {
  const end = Date.now() + ms
  let last = null
  while (Date.now() < end) {
    last = await value('job_status', { jobId: id }, 5_000)
    if (['done', 'failed', 'cancelled'].includes(last.state)) return last
    await sleep(300)
  }
  await call('job_cancel', { jobId: id }, 3_000)
  return { ...(last || {}), state: 'cancelled', reason: 'test_timeout' }
}
const entities = async (radius = 32) => (await value('query_entities', { radius, limit: 200 }, 5_000)).entities || []
const types = new Set(['minecraft:skeleton', 'minecraft:zombie', 'minecraft:pillager', 'minecraft:ravager', 'minecraft:blaze'])
const hostiles = async (type) => (await entities()).filter((e) => types.has(e.type) && (!type || e.type === type))
const perf = async () => (await value('get_state', { compact: true }, 5_000)).player || {}
const summon = async (type, x, y, z, extra = '') => {
  const cmd = `/summon ${type} ${x} ${y} ${z} {NoAI:1b,Silent:1b,PersistenceRequired:1b${extra}}`
  return rt.store.rpc('command', { command: cmd }, 5)
}

const PLAN = [
  { type: 'minecraft:skeleton', label: '小白', count: 5, method: 'bow', positions: [3, 5, 7, 9, 11].map((x) => [x, -59, 0]) },
  { type: 'minecraft:zombie', label: '僵尸', count: 10, method: 'sword', positions: [3, 5, 7, 9, 11, 3, 5, 7, 9, 11].map((x, i) => [x, -59, i < 5 ? 2 : -2]) },
  { type: 'minecraft:pillager', label: '掠夺者', count: 3, method: 'bow', positions: [3, 6, 9].map((x) => [x, -59, 4]) },
  { type: 'minecraft:ravager', label: '掠夺兽', count: 1, method: 'sword', positions: [[4, -59, 4]] },
  { type: 'minecraft:blaze', label: '烈焰人', count: 5, method: 'bow', positions: [3, 6, 9, 12, 15].map((x) => [x, -57, 0]) },
]

const out = { generatedAt: new Date().toISOString(), plan: PLAN, rounds: [], final: null }
for (const round of PLAN) {
  const rec = { ...round, summoned: 0, killed: 0, attempts: [], errors: [] }
  for (let i = 0; i < round.count; i++) {
    const [x, y, z] = round.positions[i]
    try {
      const r = await summon(round.type, x, y, z, round.type === 'minecraft:blaze' ? ',NoGravity:1b' : '')
      if (r && r.ok) rec.summoned++
      else rec.errors.push(r)
    } catch (e) {
      rec.errors.push(String(e))
    }
  }
  await sleep(1200)
  let wave = await hostiles(round.type)
  rec.spawnedSeen = wave.length
  const total = wave.length
  let guard = 0
  while (wave.length && guard++ < Math.max(40, total * 6)) {
    const target = wave[0]
    const useBow = round.method === 'bow'
    const r = await call(useBow ? 'combat_attack' : 'kill_target_close',
      useBow ? { entityId: target.id, weapon: 'minecraft:bow', timeoutSeconds: 15 }
        : { weapon: 'minecraft:diamond_sword', timeoutSeconds: 30 }, 4_000)
    if (r.value?.jobId) rec.attempts.push(await waitJob(r.value.jobId, useBow ? 20_000 : 40_000))
    else rec.attempts.push({ error: r.error || 'no_job' })
    await sleep(250)
    wave = await hostiles(round.type)
  }
  rec.killed = total - wave.length
  rec.remaining = wave.length
  rec.playerHealth = (await perf()).health
  out.rounds.push(rec)
  console.error(`[wave] ${round.label}: summoned=${total} killed=${rec.killed} remaining=${rec.remaining} health=${rec.playerHealth}`)
}
out.final = await perf()
out.hostilesLeft = await hostiles()
fs.mkdirSync(OUT, { recursive: true })
fs.writeFileSync(path.join(OUT, 'simple-wave-live.json'), JSON.stringify(out, null, 2) + '\n')
console.log(JSON.stringify({ rounds: out.rounds.map((r) => ({ label: r.label, want: r.count, spawned: r.spawnedSeen, killed: r.killed, remaining: r.remaining })), final: out.final, hostilesLeft: out.hostilesLeft.length }, null, 2))
