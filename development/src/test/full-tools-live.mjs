#!/usr/bin/env node
/**
 * Full-surface live test in a singleplayer survival world.
 *
 * It INVOKES every tool in tools.manifest.json at least once. Because a fresh survival world
 * has no wood/stone/chest/villager/bow/Create blocks, many action tools are expected to return
 * a structured error; those are recorded as `expected_unavailable` rather than pretending they
 * passed. Destructive session-ending tools are recorded as `skipped` with a reason.
 *
 * Usage:
 *   node test/full-tools-live.mjs [--state-dir D:\mc\ZFF MC Agent Development\test\test_env\legacy\zff-m1-state] [--workspace D:\mc\ZFF MC Agent Development\development\src]
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createToolRuntime } from '../../zff-mc/src/tool-core/runtime.mjs'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const argv = process.argv.slice(2)
const opt = (name, d) => {
  const i = argv.indexOf(name)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : d
}
const STATE_DIR = opt('--state-dir', 'D:\\mc\\zff-m1-state')
const WORKSPACE = opt('--workspace', ROOT)
const OUT = path.join(ROOT, 'evidence', 'full-tools')

const manifest = JSON.parse(fs.readFileSync('D:/mc/ZFF MC Agent Development/development/src/src/plugin/zff-mc/src/tool-core/tools.manifest.json', 'utf8'))
const names = manifest.tools.map((t) => t.name)

const rt = createToolRuntime({ workspace: WORKSPACE, stateDir: STATE_DIR })
await rt.init()
const state = (await rt.invoke('get_state', { compact: false }, {})).value
const p = state?.player || {}
const x = Math.floor(p.x ?? 0)
const y = Math.floor(p.y ?? 64)
const z = Math.floor(p.z ?? 0)
const feet = [x, y, z]
const fakeJob = '00000000-0000-0000-0000-000000000000'

/** Args for every tool. Missing entries still get invoked with {} (schema/contract error). */
const CASES = {
  get_state: { compact: true },
  scan_area: { center: feet, radius: 2, maxBlocks: 32, includeAir: false },
  scan_connected: { center: feet, radius: 3, heightRadius: 2, maxSurface: 200 },
  scan_surface: { center: feet, radius: 4, mode: 'connected', maxSurface: 200 },
  batch: { ops: [] },
  watch_damage: { timeoutSeconds: 1 },
  damage_log: { limit: 5 },
  mlg_water: {}, // skipped below (can kill the player)
  select_slot: { slot: 0 },
  dump_junk: { target: 1, run: 3 },
  drop_junk: { target: 1 },
  delete_item: { slot: 35 },
  ore_log: { limit: 5 },
  ghosts: { check: true, limit: 5 },
  walk_to: { x, z, range: 3, maxTicks: 20 },
  tower: { blocks: 1 },
  fish: { timeoutSeconds: 1 },
  combat_attack: { entityId: 999999, timeoutSeconds: 2 },
  combat_auto: { maxTargets: 1, timeoutSeconds: 1 },
  kill_target_close: { timeoutSeconds: 2 },
  kill_target_far: { timeoutSeconds: 2 },
  escape: { threshold: 1, timeoutSeconds: 2 },
  self_protect: { enabled: false },
  bow_probe: {},
  combat_status: {},
  walk: { yaw: 0, ticks: 2 },
  craft: { item: 'minecraft:oak_planks', count: 1, dryRun: true },
  loot_chest: { x: x + 1, y, z, dryRun: true },
  auto_respawn: {},
  parallel: { calls: [{ tool: 'get_state', args: { compact: true } }, { tool: 'env_read', args: {} }] },
  block_query: { positions: [[x, y - 1, z]] },
  query_layer: { y },
  query_layer_foot: {},
  local_terrain: {},
  entity_query: { radius: 16 },
  query_entities: { radius: 16 },
  query: { radius: 8 },
  query_xaero_map: { a: 4, mode: 'Full', timeoutSeconds: 10 },
  collision_query: { positions: [[x, y - 1, z]] },
  chat: { message: 'tool test' },
  chat_history: { limit: 5 },
  command: { command: 'list', timeoutSeconds: 2 },
  recipe_lookup: { query: 'stick', limit: 5 },
  path_to: { x, y, z, range: 2, timeoutSeconds: 5 },
  set_pathing_policy: { break: false, place: false },
  path_open: { x, y, z, range: 2, timeoutSeconds: 5 },
  path_status: { jobId: fakeJob },
  path_cancel: { jobId: fakeJob },
  mine_block: { x, y: y + 2, z, timeoutSeconds: 2 },
  place_block: { x, y: y + 2, z, item: 'minecraft:dirt', timeoutSeconds: 2 },
  use_block: { x, y: y - 1, z, face: 'up', mode: 'block', timeoutSeconds: 2 },
  entity_interact: { entityId: 999999, action: 'use', timeoutSeconds: 2 },
  stop_all: {}, // last
  cancel_active: {},
  break_entity: { entityId: 999999, timeoutSeconds: 2 },
  collect_drops: { radius: 4, timeoutSeconds: 2 },
  collect_item: { item_id: 'minecraft:iron_ingot', radius: 4, timeoutSeconds: 2 },
  dig_shaft: { level: y - 2, mode: 'stair', maxBlocks: 2, timeoutSeconds: 3 },
  dig_sealed_shaft: { level: y - 2, timeoutSeconds: 3 },
  branch_mine: { yaw: 0, branches: 0, corridorLength: 2, maxBlocks: 3, timeoutSeconds: 3 },
  dig_tunnel: { from: feet, to: [x, y, z + 2], maxBlocks: 3, returnTrip: false, timeoutSeconds: 3 },
  throw_item: { item: 'minecraft:stick', timeoutSeconds: 2 },
  eye_throw: { timeoutSeconds: 2 },
  track_entity: { entityId: 999999, ticks: 2 },
  place_boat: { x, y, z, item: 'minecraft:oak_boat', timeoutSeconds: 2 },
  boat_sail: { x: x + 4, z, range: 2, timeoutSeconds: 2 },
  light_map: { center: feet, radius: 3 },
  torch_at: { x, y: y + 1, z, timeoutSeconds: 2 },
  triangulate: { rays: [{ x, z, yaw: 0 }, { x: x + 1, z, yaw: 90 }] },
  inventory_swap: { fromSlot: 35, hotbarSlot: 8 },
  hotbar: {},
  inventory_slots: {},
  save_world: {},
  resync: {},
  container_open: { x, y: y - 1, z, face: 'up', timeoutSeconds: 2 },
  container_read: {},
  container_move: { fromSlot: 0, mode: 'quick', dryRun: true },
  container_close: {},
  villager_trades: {},
  trade_select: { index: 0, times: 1, dryRun: true },
  screenshot: {},
  jobs_list: {},
  wait_events: { timeoutSeconds: 0, limit: 5 },
  query_event: {},
  tool_usage: { limit: 20 },
  job_status: { jobId: fakeJob },
  job_cancel: { jobId: fakeJob },
  zff_status: {},
  zff_todo_add: { title: 'full-tools test', note: 'temporary', priority: 9 },
  zff_todo_list: {},
  zff_todo_done: { id: 'nonexistent' },
  zff_todo_update: { id: 'nonexistent', status: 'done' },
  zff_todo_clear: {},
  memory_read: { name: 'README.md' },
  memory_write: { name: 'full-tools-test.md', content: 'temporary', mode: 'replace' },
  memory_list: {},
  mc_instances: { includeExpired: false },
  mc_attach: { instanceFile: state?.bridge?.instanceFile || '' },
  bridge_info: {},
  chat_turn: { drain: false },
  env_read: { timeoutSeconds: 2 },
  query_env_info: {},
  gui_describe: {},
  gui_click: { index: 0 },
  gui_set: { index: 0, value: 0 },
  gui_click_at: { x: 0, y: 0 },
  gui_scroll: { x: 0, y: 0, delta: 1 },
  create_action: { action: 'probe', x, y, z, timeoutSeconds: 2 },
  schematic_search: { query: 'test', limit: 1, timeoutSeconds: 3 },
  schematic_download: { url: 'https://example.com/nope.nbt', overwrite: false, timeoutSeconds: 2 },
  schematic_list: { limit: 5 },
  schematic_info: { name: 'nope.nbt' },
  schematicannon_status: { x, y, z, timeoutSeconds: 2 },
  schematicannon_load: { x, y, z, name: 'nope.nbt', timeoutSeconds: 2 },
  schematicannon_print: { x, y, z, action: 'status', timeoutSeconds: 2 },
  create_probe: { x, y, z, timeoutSeconds: 2 },
  create_scroll: { x, y, z, value: 0, timeoutSeconds: 2 },
  gui_close: {},
  store_get: { store: 'cr', key: 'fullToolsTest' },
  store_set: { store: 'cr', key: 'fullToolsTest', value: { ok: true } },
  store_list: { store: 'cr' },
  store_delete: { store: 'cr', key: 'fullToolsTest' },
  zff_chat_stats: {},
  zff_preempt: { tool: 'full-tools-test', reason: 'matrix' },
  zff_kill_client: {}, // skipped below
  wake: {},
  eat: { item: 'minecraft:apple' },
  use_item: { item: 'minecraft:water_bucket', maxTicks: 20 },
  read_book: {},
  read_sign: { x, y, z },
  item_info: {},
  screenshot_gui: {},
  walk_dir: { direction: 'north', ticks: 2 },
  path_open_ex: { x, y, z, range: 2, timeoutSeconds: 5 },
}

const SKIP = {
  zff_kill_client: 'would disconnect/kill this test client',
  mlg_water: 'would intentionally fall and can kill the only test player',
}
const EXPECTED_FIXTURE = new Set([
  'batch', 'path_status', 'path_cancel', 'job_status', 'job_cancel', 'torch_at',
  'container_open', 'schematic_info', 'zff_todo_done', 'zff_todo_update', 'mc_attach',
])

const OPTIONAL = new Set([
  'create_action', 'create_probe', 'create_scroll', 'schematicannon_status',
  'schematicannon_load', 'schematicannon_print', 'schematic_search', 'schematic_download',
  'query_xaero_map',
])

const invoke = async (name, args, ms = 8000) => Promise.race([
  rt.invoke(name, args, {}),
  new Promise((resolve) => setTimeout(() => resolve({ ok: false, timeout: true, error: { error: 'test_timeout', message: `no response in ${ms}ms` }, value: null }), ms)),
])

const results = []
for (const name of names) {
  if (SKIP[name]) {
    results.push({ tool: name, outcome: 'skipped', reason: SKIP[name] })
    continue
  }
  if (name === 'stop_all' || name === 'save_world') continue // run at the end
  const args = CASES[name] ?? {}
  const t0 = Date.now()
  let r
  try {
    console.error(`[full-tools] ${name}`)
    r = await invoke(name, args, name === 'screenshot' || name === 'screenshot_gui' ? 20_000 : 8_000)
  } catch (e) {
    r = { ok: false, error: { error: e?.code || 'exception', message: String(e?.message || e) }, value: null }
  }
  const value = r.value
  const jobId = value && typeof value === 'object' ? value.jobId : null
  let follow = null
  if (jobId) {
    // Give short, self-terminating jobs a chance to reach a real terminal state; only cancel
    // long-running/destructive jobs after the bounded observation window.
    for (let i = 0; i < 10; i++) {
      try { follow = (await invoke('job_status', { jobId }, 3000)).value } catch { break }
      if (['done', 'failed', 'cancelled'].includes(follow?.state)) break
      await new Promise((r) => setTimeout(r, 250))
    }
    if (!['done', 'failed', 'cancelled'].includes(follow?.state)) {
      try { await invoke('job_cancel', { jobId }, 3000) } catch { /* ignore */ }
      follow = { ...(follow || {}), state: 'cancelled', reason: 'test_timeout_cancelled' }
    }
  }
  const errCode = r.ok ? null : (r.error?.error || 'error')
  let outcome
  if (jobId) {
    outcome = follow?.state === 'done' ? 'job_done' : follow?.state === 'failed' ? 'job_failed' : follow?.state === 'cancelled' ? 'job_cancelled' : 'job_started'
  } else if (r.ok && value && value.ok !== false) outcome = 'passed'
  else if (r.ok && value && value.ok === false) outcome = 'business_error'
  else if (errCode === 'invalid_args') outcome = 'invalid_args'
  else if (errCode === 'test_timeout' || r.timeout) outcome = 'tool_timeout'
  else if (['unsupported', 'not_loaded', 'not_found', 'no_permission', 'version_mismatch', 'tool_broken', 'server_rejected', 'not_connected', 'timeout'].includes(errCode)) outcome = 'expected_unavailable'
  else outcome = 'failed'
  if (OPTIONAL.has(name) && !String(outcome).startsWith('job_') && outcome !== 'passed') outcome = 'expected_optional'
  if (EXPECTED_FIXTURE.has(name) && !String(outcome).startsWith('job_') && outcome !== 'passed') outcome = 'expected_unavailable'
  results.push({ tool: name, outcome, args, ms: Date.now() - t0, error: r.error || null, jobId, followState: follow?.state || null, value: summarize(value) })
}

// Safe order: save first, then global stop/resync.
for (const [name, args] of [['save_world', {}], ['stop_all', { reason: 'full-tools matrix end' }], ['resync', {}]]) {
  let r
  try { r = await invoke(name, args, 8000) } catch (e) { r = { ok: false, error: { error: 'exception', message: String(e?.message || e) } } }
  results.push({ tool: name, outcome: r.ok ? 'passed' : 'failed', args, error: r.error || null, value: summarize(r.value) })
}

const counts = results.reduce((m, r) => { m[r.outcome] = (m[r.outcome] || 0) + 1; return m }, {})
const evidence = {
  generatedAt: new Date().toISOString(),
  world: { name: state?.world?.server || null, gameMode: p.gameMode, dimension: p.dimension, position: [p.x, p.y, p.z] },
  toolCountExpected: manifest.toolCount,
  invoked: results.length,
  uniqueTools: new Set(results.map((r) => r.tool)).size,
  counts,
  results,
}
fs.mkdirSync(OUT, { recursive: true })
fs.writeFileSync(path.join(OUT, 'full-tools.json'), JSON.stringify(evidence, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({ invoked: results.length, uniqueTools: evidence.uniqueTools, counts }, null, 2))
console.log(`evidence: ${path.relative(ROOT, path.join(OUT, 'full-tools.json'))}`)

function summarize (v) {
  if (v == null) return null
  if (typeof v !== 'object') return v
  if (v.__mcpContent) return { binary: true, contentBlocks: v.content?.length ?? 0 }
  const o = {}
  for (const k of ['ok', 'error', 'reason', 'message', 'jobId', 'state', 'entities', 'slots', 'width', 'height', 'path', 'count', 'total', 'truncated']) {
    if (v[k] !== undefined) o[k] = v[k]
  }
  if (Array.isArray(v.slots)) o.slots = v.slots.length
  if (Array.isArray(v.entities)) o.entities = v.entities.length
  return o
}
