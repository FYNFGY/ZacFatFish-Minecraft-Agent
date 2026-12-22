/**
 * ZFF MC transaction-layer script: surface-route
 *
 * Run with the `run_script` root tool (ZFF mode), or copy this body into it.
 * It is a dry run by default; set DRY_RUN = false to execute.
 *
 * Algorithm:
 *  1. get_state + skyLight check
 *  2. scan_area(filter=grass_block, radius=64)
 *  3. keep grass whose above cell is open air with skyLight > 0
 *  4. choose nearest, path_to(allowBreak/allowPlace)
 *  5. retry once with force:true if the first path fails
 *  6. verify and return the exact operation sequence
 *
 * Only the transaction DSL is used: call/observe/sleep/log. No fs/network/process.
 */
const DRY_RUN = true
const SEARCH_RADIUS = 64
const PATH_TIMEOUT_MS = 180_000

function unwrap (r) {
  return r && r.value !== undefined ? r.value : r
}

function blockPos (b) {
  const p = b && (b.pos || b.value)
  return Array.isArray(p) && p.length >= 3 ? p : null
}

function jobOf (r) {
  const v = unwrap(r)
  if (!v || typeof v !== 'object') return null
  if (v.jobId) return v
  if (v.job && v.job.jobId) return v.job
  if (v.value && v.value.jobId) return v.value
  return null
}

async function waitJob (jobId, timeoutMs) {
  const started = now()
  while (now() - started < timeoutMs) {
    const s = unwrap(await call('job_status', { jobId }))
    if (s && ['done', 'failed', 'cancelled'].includes(s.state)) return s
    await sleep(750)
  }
  throw new Error('job timeout: ' + jobId)
}

const sequence = []
const st = unwrap(await call('get_state', {}))
const p = st && st.player
if (!p) throw new Error('no player state')
sequence.push({ step: 'get_state', player: { x: p.x, y: p.y, z: p.z } })

const feet = [p.blockX, p.blockY, p.blockZ]
const near = unwrap(await call('block_query', {
  positions: [[feet[0], feet[1], feet[2]], [feet[0], feet[1] + 1, feet[2]]],
}))
const sky = Math.max(0, ...((near && near.blocks) || []).map((b) => Number(b.skyLight) || 0))
if (sky > 0 && p.onGround) {
  log('already on the surface at ' + p.x + ',' + p.y + ',' + p.z)
  return { ok: true, result: 'already_surface', sequence }
}

const scan = unwrap(await call('scan_area', {
  center: feet,
  radius: SEARCH_RADIUS,
  shape: 'cube',
  filter: 'grass_block',
  includeAir: false,
  maxBlocks: 200,
}))
const grass = ((scan && scan.blocks) || [])
  .map((b) => ({ pos: blockPos(b), id: b.id }))
  .filter((b) => b.pos && b.id === 'minecraft:grass_block')
sequence.push({ step: 'scan_surface', candidates: grass.length, radius: SEARCH_RADIUS })

const valid = []
for (let i = 0; i < grass.length; i += 32) {
  const batch = grass.slice(i, i + 32)
  const q = unwrap(await call('block_query', {
    positions: batch.map((g) => [g.pos[0], g.pos[1] + 1, g.pos[2]]),
  }))
  const byKey = new Map(((q && q.blocks) || []).map((b) => {
    const bp = blockPos(b)
    return [bp ? bp.join(',') : '', b]
  }))
  for (const g of batch) {
    const [x, y, z] = g.pos
    const above = byKey.get([x, y + 1, z].join(','))
    if (!above || above.id !== 'minecraft:air') continue
    if ((Number(above.skyLight) || 0) <= 0) continue
    valid.push({ x, y, z, standY: y + 1, skyLight: above.skyLight })
  }
}
valid.sort((a, b) => {
  const da = (a.x - p.x) ** 2 + (a.standY - p.y) ** 2 + (a.z - p.z) ** 2
  const db = (b.x - p.x) ** 2 + (b.standY - p.y) ** 2 + (b.z - p.z) ** 2
  return da - db
})
if (!valid.length) {
  return { ok: false, error: 'no_open_air_surface', sequence }
}
const target = valid[0]
sequence.push({ step: 'select_target', target, alternatives: valid.slice(0, 5) })
log('target ' + JSON.stringify(target))
if (DRY_RUN) return { ok: true, dryRun: true, sequence }

const base = {
  x: target.x, y: target.standY, z: target.z,
  range: 1, allowBreak: true, allowPlace: true, timeoutSeconds: 180,
}
let job = jobOf(await call('path_to', base))
if (!job) throw new Error('path_to returned no job')
sequence.push({ step: 'path_to', jobId: job.jobId, args: base })
let result = await waitJob(job.jobId, PATH_TIMEOUT_MS)
sequence.push({ step: 'path_to_result', state: result.state, error: result.error || null, metrics: result.metrics || null })

if (result.state !== 'done') {
  const retry = { ...base, force: true, timeoutSeconds: 120 }
  job = jobOf(await call('path_to', retry))
  if (!job) throw new Error('force path_to returned no job')
  sequence.push({ step: 'path_to_retry_force', jobId: job.jobId, args: retry })
  result = await waitJob(job.jobId, PATH_TIMEOUT_MS)
  sequence.push({ step: 'path_to_retry_result', state: result.state, error: result.error || null, metrics: result.metrics || null })
}
const end = unwrap(await call('get_state', {}))
sequence.push({ step: 'verify', player: end?.player || null })
log('finished: ' + JSON.stringify({ state: result.state, player: end?.player || null }))
return { ok: result.state === 'done', sequence }
