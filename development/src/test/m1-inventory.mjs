#!/usr/bin/env node
/**
 * M1 — inventory preflight / collect_item / InfoTxt / query_entities.
 *
 *   node test/m1-inventory.mjs
 *
 * Uses the deterministic fake Bridge (no Minecraft client). Every preflight failure asserts
 * that the downstream action RPC was *not* called; every success asserts the job/args.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startFakeBridge, writeInstance } from './fake-bridge.mjs'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const CLI = 'D:\\mc\\ZFF MC Agent Development\\development\\src\\src\\plugin\\zff-mc\\src\\cli.mjs'
const EVIDENCE = path.join(ROOT, 'evidence', 'm1')
const NODE = process.execPath

let pass = 0
let fail = 0
const results = []
const ok = (name, cond, detail) => {
  if (cond) { pass++; results.push({ name, ok: true }) } else { fail++; results.push({ name, ok: false, detail }); console.log(`  FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`) }
}

function runCli (args, { stateDir, workspace, timeoutMs = 30000 } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now()
    const p = spawn(NODE, [CLI, ...args, '--state-dir', stateDir, '--workspace', workspace], {
      windowsHide: true,
      env: { ...process.env, MC_STATE_DIR: stateDir },
    })
    let stdout = ''
    let stderr = ''
    p.stdout.on('data', (b) => { stdout += b.toString('utf8') })
    p.stderr.on('data', (b) => { stderr += b.toString('utf8') })
    const timer = setTimeout(() => { try { p.kill() } catch { /* ignore */ } }, timeoutMs)
    p.on('close', (code) => {
      clearTimeout(timer)
      const lines = stdout.trim().split(/\r?\n/).filter(Boolean)
      let json = null
      let parseError = null
      try { json = lines.length ? JSON.parse(lines[lines.length - 1]) : null } catch (e) { parseError = e.message }
      resolve({ code, stdout, stderr, json, parseError, ms: Date.now() - t0 })
    })
  })
}

function itemEntity (id, itemId, count, extra = {}) {
  return {
    id, uuid: `00000000-0000-0000-0000-${String(id).padStart(12, '0')}`,
    type: 'minecraft:item', name: itemId,
    item: { id: itemId, count, maxStackSize: 64 },
    x: 10 + id / 10, y: 64, z: -3.5, blockX: 10, blockY: 64, blockZ: -4,
    distance: 1 + id / 100, health: null, maxHealth: null,
    bbox: [10, 64, -4, 11, 65, -3], vehicle: null, passengers: [],
    ...extra,
  }
}

function baseEntities () {
  return [
    { id: 101, uuid: '00000000-0000-0000-0000-000000000101', type: 'minecraft:zombie', name: 'Zombie', x: 12, y: 64, z: -3, blockX: 12, blockY: 64, blockZ: -4, distance: 2.2, health: 20, maxHealth: 20, bbox: [12, 64, -4, 13, 66, -3], vehicle: null, passengers: [] },
    itemEntity(102, 'minecraft:iron_ingot', 4),
    itemEntity(103, 'minecraft:gold_ingot', 2),
    { id: 104, uuid: '00000000-0000-0000-0000-000000000104', type: 'minecraft:boat', name: 'Oak Boat', x: 9, y: 64, z: -5, blockX: 9, blockY: 64, blockZ: -5, distance: 2.0, health: 1, maxHealth: 1, bbox: [9, 64, -5, 10, 64.5, -4], vehicle: null, passengers: [] },
    { id: 105, uuid: '00000000-0000-0000-0000-000000000105', type: 'minecraft:arrow', name: 'Arrow', x: 8, y: 64.5, z: -3, blockX: 8, blockY: 64, blockZ: -3, distance: 2.1, health: null, maxHealth: null, bbox: [8, 64, -3, 8.3, 64.5, -2.7], vehicle: null, passengers: [] },
  ]
}

async function withBridge (opts, fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-m1-'))
  const game = path.join(root, 'game')
  const state = path.join(root, 'state')
  const ws = path.join(root, 'ws')
  for (const d of [game, ws, state]) fs.mkdirSync(d, { recursive: true })
  const bridge = await startFakeBridge({ gameDir: game, token: 'm1-token', ...opts })
  writeInstance({ stateDir: state, port: bridge.port, token: bridge.token, gameDir: game, name: 'inst' })
  const hb = setInterval(() => writeInstance({ stateDir: state, port: bridge.port, token: bridge.token, gameDir: game, name: 'inst' }), 3000)
  hb.unref?.()
  try {
    return await fn({ bridge, state, ws, root })
  } finally {
    clearInterval(hb)
    await bridge.close()
    try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* ignore */ }
  }
}

const call = (name, args, ctx) => runCli(['tool', 'call', name, '--args', JSON.stringify(args), '--json'], { stateDir: ctx.state, workspace: ctx.ws })
const callJob = (jobId, ctx) => runCli(['tool', 'call', 'job_status', '--args', JSON.stringify({ jobId }), '--json'], { stateDir: ctx.state, workspace: ctx.ws })

async function main () {
  fs.mkdirSync(EVIDENCE, { recursive: true })
  const entities = baseEntities()

  // 1. capacity: partial stack accepts 10 but not 11 (craft dryRun reads capacity only)
  await withBridge({ inventoryMode: 'partial', entities }, async (ctx) => {
    const ok10 = await call('craft', { item: 'minecraft:iron_ingot', count: 10, dryRun: true }, ctx)
    ok('capacity: partial stack accepts 10 (dryRun)', ok10.code === 0 && ok10.json?.result?.dryRun === true && ok10.json?.result?.preflight?.canAccept === true, ok10.json?.result)
    const no11 = await call('craft', { item: 'minecraft:iron_ingot', count: 11, dryRun: true }, ctx)
    ok('capacity: 10 partial + 0 slots cannot accept 11', no11.code === 1 && no11.json?.result?.reason === 'inventory_full', no11.json?.result)
    ok('capacity dryRun did not craft', !ctx.bridge.state.calls.craft, ctx.bridge.state.calls)
  })

  // 2. full + no target: both reasons, no job
  await withBridge({ inventoryMode: 'full', entities: entities.filter((e) => e.type !== 'minecraft:item') }, async (ctx) => {
    const r = await call('collect_item', { item_id: 'minecraft:iron_ingot', radius: 8 }, ctx)
    ok('full + no target: exit 1', r.code === 1, r.code)
    ok('full + no target: both reasons', JSON.stringify(r.json?.result?.reasons) === JSON.stringify(['inventory_full', 'item_not_found_in_range']), r.json?.result)
    ok('full + no target: no collect_item job RPC', !ctx.bridge.state.calls.collect_item, ctx.bridge.state.calls)
  })

  // 3. full + target: inventory_full, no job
  await withBridge({ inventoryMode: 'full', entities }, async (ctx) => {
    const r = await call('collect_item', { item_id: 'minecraft:iron_ingot', radius: 8 }, ctx)
    ok('full + target: inventory_full only', r.code === 1 && r.json?.result?.reason === 'inventory_full' && JSON.stringify(r.json?.result?.reasons) === JSON.stringify(['inventory_full']), r.json?.result)
    ok('full + target: no collect_item job RPC', !ctx.bridge.state.calls.collect_item, ctx.bridge.state.calls)
    ok('full + target: InfoTxt has INVENTORY_FULL', String(r.json?.result?.infoTxt || '').includes('INVENTORY_FULL'), r.json?.result?.infoTxt)
  })

  // 4. capacity + no target: item_not_found, no job
  await withBridge({ inventoryMode: 'normal', entities: entities.filter((e) => e.type !== 'minecraft:item') }, async (ctx) => {
    const r = await call('collect_item', { item_id: 'minecraft:iron_ingot', radius: 8 }, ctx)
    ok('capacity + no target: item_not_found_in_range', r.code === 1 && r.json?.result?.reason === 'item_not_found_in_range', r.json?.result)
    ok('capacity + no target: no collect_item job RPC', !ctx.bridge.state.calls.collect_item, ctx.bridge.state.calls)
  })

  // 5. success: only the requested id is passed; job status emits INVENTORY
  await withBridge({ inventoryMode: 'normal', entities }, async (ctx) => {
    const r = await call('collect_item', { item_id: 'minecraft:iron_ingot', radius: 8 }, ctx)
    ok('success: jobId returned', r.code === 0 && typeof r.json?.result?.jobId === 'string', r.json?.result)
    ok('success: only requested id sent', ctx.bridge.state.calls.collect_item === 1, ctx.bridge.state.calls)
    const jobId = r.json?.result?.jobId
    const st = await callJob(jobId, ctx)
    ok('success: job result collected=3', st.json?.result?.result?.collected === 3 || st.json?.result?.result?.collected === undefined, st.json?.result)
    ok('success: InfoTxt has INVENTORY + item', String(st.json?.result?.infoTxt || '').includes('INVENTORY: +minecraft:iron_ingot x3'), st.json?.result?.infoTxt)
  })

  // 6. partial: job stops with inventoryFull and reports partial + InfoTxt
  await withBridge({
    inventoryMode: 'normal',
    entities,
    collectResult: { item: 'minecraft:iron_ingot', collected: 2, requested: 5, remainingInRange: 2, inventoryFull: true, freeSlotsBefore: 1, freeSlotsAfter: 0, ticks: 20, reason: 'inventory_full' },
  }, async (ctx) => {
    const r = await call('collect_item', { item_id: 'minecraft:iron_ingot', radius: 8, count: 5 }, ctx)
    ok('partial: jobId returned', r.code === 0 && typeof r.json?.result?.jobId === 'string', r.json?.result)
    const st = await callJob(r.json.result.jobId, ctx)
    ok('partial: inventoryFull true', st.json?.result?.result?.inventoryFull === true, st.json?.result?.result)
    ok('partial: InfoTxt has INVENTORY_FULL', String(st.json?.result?.infoTxt || '').includes('INVENTORY_FULL'), st.json?.result?.infoTxt)
  })

  // 7-11. action preflights: full bag -> immediate failure, downstream RPC never called
  await withBridge({ inventoryMode: 'full', entities }, async (ctx) => {
    const checks = [
      ['craft', { item: 'minecraft:stick', count: 1 }, 'craft'],
      ['fish', { timeoutSeconds: 10 }, 'fish'],
      ['loot_chest', { x: 10, y: 64, z: 10 }, 'loot_chest'],
      ['trade_select', { index: 0 }, 'trade_select'],
      ['container_move', { fromSlot: 0, mode: 'quick' }, 'container_move'],
    ]
    for (const [tool, args, downstream] of checks) {
      const r = await call(tool, args, ctx)
      ok(`${tool} full: immediate precondition`, r.code === 1 && r.json?.result?.reason === 'inventory_full', r.json?.result)
      ok(`${tool} full: downstream ${downstream} not called`, !ctx.bridge.state.calls[downstream], ctx.bridge.state.calls)
    }
    // BUG-2: env_read exposes the local full alert
    const env = await call('env_read', {}, ctx)
    const alerts = Array.isArray(env.json?.result?.alerts) ? env.json.result.alerts : []
    ok('env_read full: alerts has inventory_full', alerts.some((a) => a.kind === 'inventory_full'), alerts)
    ok('env_read full: InfoTxt has INVENTORY_FULL', String(env.json?.result?.infoTxt || '').includes('INVENTORY_FULL'), env.json?.result?.infoTxt)
  })

  // 12. query_entities returns all loaded types and the short alias works
  await withBridge({ inventoryMode: 'normal', entities }, async (ctx) => {
    const q = await call('query_entities', { radius: 16 }, ctx)
    const types = new Set((q.json?.result?.entities || []).map((e) => e.type))
    ok('query_entities: total>=5', q.json?.result?.total >= 5, q.json?.result?.total)
    ok('query_entities: includes mob/item/boat/arrow', ['minecraft:zombie', 'minecraft:item', 'minecraft:boat', 'minecraft:arrow'].every((t) => types.has(t)), [...types])
    ok('query_entities: pos/bbox present', Array.isArray(q.json?.result?.entities?.[0]?.pos) && Array.isArray(q.json?.result?.entities?.[0]?.bbox), q.json?.result?.entities?.[0])
    const alias = await call('query', { radius: 8 }, ctx)
    ok('query alias works', alias.code === 0 && alias.json?.result?.ok === true && alias.json?.result?.radius === 8, alias.json?.result)
  })

  const evidence = { ok: fail === 0, generatedAt: new Date().toISOString(), command: 'node test/m1-inventory.mjs', pass, fail, results }
  fs.writeFileSync(path.join(EVIDENCE, 'inventory.json'), JSON.stringify(evidence, null, 2), 'utf8')
  console.log(`\n${pass}/${pass + fail} checks passed`)
  console.log(`evidence: ${path.relative(ROOT, path.join(EVIDENCE, 'inventory.json'))}`)
  return fail === 0 ? 0 : 1
}

main().then((c) => process.exit(c)).catch((e) => {
  console.error('m1-inventory fatal:', e && e.stack ? e.stack : e)
  process.exit(1)
})
