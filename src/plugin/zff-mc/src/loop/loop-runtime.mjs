/**
 * ZFF MC / src/loop/loop-runtime.mjs
 *
 * One per session. Owns observation cache, task pool, memory and script runner.
 * Game tools return an envelope immediately; only wait_event blocks.
 */
import fs from 'node:fs'
import path from 'node:path'

import { ObservationCache } from './observation.mjs'
import { TaskPool } from './task-pool.mjs'
import { ScriptRunner } from './script-runner.mjs'
import { SessionMemory } from './session-memory.mjs'
import { createRootTools } from '../root-tools/index.mjs'

const CATALOG = (() => {
  try {
    return JSON.parse(fs.readFileSync(new URL('../tool-core/tools/catalog.json', import.meta.url), 'utf8'))
  } catch { return { tools: [] } }
})()
const BY_NAME = new Map(CATALOG.tools.map((t) => [t.name, t]))
const MINING_TOOLS = new Set(['mine_block', 'dig_shaft', 'dig_sealed_shaft', 'dig_tunnel', 'branch_mine'])
// These are categorized as actions but are short, synchronous menu transactions. Returning
// their envelope after 25 ms made the caller believe the move was done while the GUI had
// already been left/closed before the actual click sequence completed.
const SYNC_ACTIONS = new Set([
  'container_open', 'container_read', 'container_move', 'container_close',
  'inventory_swap', 'select_slot', 'hotbar', 'inventory_slots',
])
const TERMINAL = new Set(['done', 'failed', 'cancelled'])

function valueOf (r) {
  if (!r) return null
  if (r.ok === false) return null
  return r.value
}

function inventoryMap (snapshot) {
  const map = new Map()
  for (const s of snapshot?.inventory?.slots || []) {
    if (!s?.id || s.id === 'minecraft:air') continue
    map.set(String(s.id), Number(s.count) || 0)
  }
  return map
}

function inventoryDelta (before, after) {
  const a = inventoryMap(before)
  const b = inventoryMap(after)
  const added = []
  const removed = []
  const changed = []
  for (const [id, count] of b) {
    const prev = a.get(id) || 0
    if (count > prev) added.push({ id, count: count - prev })
    else if (count < prev) changed.push({ id, from: prev, to: count })
  }
  for (const [id, count] of a) {
    if (!b.has(id)) removed.push({ id, count })
  }
  return { changed: added.length > 0 || removed.length > 0 || changed.length > 0, added, removed, adjusted: changed }
}

function nearbySummary (snapshot) {
  const entities = Array.isArray(snapshot?.entities) ? snapshot.entities : []
  const items = entities.filter((e) => /:item$|^item$/i.test(String(e?.type || '')))
  const players = entities.filter((e) => /player/i.test(String(e?.type || '')))
  return {
    entities: entities.length,
    items: items.length,
    players: players.length,
    itemDrops: items.slice(0, 20).map((e) => ({ id: e.item?.id || e.id || e.type, count: e.item?.count ?? e.count ?? 1, pos: e.pos || [e.x, e.y, e.z], distance: e.distance ?? null })),
  }
}

function stateOf (snapshot, extra = {}) {
  const s = snapshot || {}
  return {
    player: s.player ?? null,
    alive: s.alive ?? null,
    dead: s.dead ?? null,
    pos: s.position ?? s.reachability?.center ?? null,
    hp: s.health ?? null,
    maxHp: s.maxHp ?? null,
    food: s.food ?? null,
    saturation: s.saturation ?? null,
    dimension: s.dimension ?? null,
    gameMode: s.gameMode ?? null,
    movementStuck: s.movementStuck ?? null,
    time: s.gameTime ?? null,
    weather: s.weather ?? null,
    inventory: s.inventory ?? null,
    inventoryUsed: s.inventory?.usedSlots ?? null,
    nearby: nearbySummary(s),
    ...extra,
  }
}

function deltaOf (before, after, extra = {}) {
  const p0 = before?.reachability?.center || null
  const p1 = after?.reachability?.center || null
  const dist = p0 && p1 ? Math.hypot((p1[0] || 0) - (p0[0] || 0), (p1[1] || 0) - (p0[1] || 0), (p1[2] || 0) - (p0[2] || 0)) : null
  return {
    inventory: inventoryDelta(before, after),
    hp: Number(after?.health ?? 0) - Number(before?.health ?? 0),
    food: Number(after?.food ?? 0) - Number(before?.food ?? 0),
    movedBlocks: dist == null ? null : Math.round(dist * 100) / 100,
    position: p1,
    ...extra,
  }
}

function itemDropsFrom (result, target = null) {
  const entities = result?.entities || result?.value?.entities || result || []
  if (!Array.isArray(entities)) return []
  return entities
    .filter((e) => /:item$|^item$/i.test(String(e?.type || '')))
    .map((e) => {
      const pos = e.pos || [e.x, e.y, e.z]
      const dist = target && pos?.length ? Math.hypot((pos[0] || 0) - target[0], (pos[1] || 0) - target[1], (pos[2] || 0) - target[2]) : null
      return { id: e.item?.id || e.id || 'minecraft:item', count: e.item?.count ?? e.count ?? 1, pos, distance: dist == null ? null : Math.round(dist * 100) / 100 }
    })
}

function obsEnvelope (observation, base) {
  const snap = observation?.snapshot?.() || null
  return { ...(snap || {}), ...(base || {}), observation: snap }
}

export class LoopRuntime {
  constructor ({ runtime, workspace, sessionId, now = () => Date.now() }) {
    this.runtime = runtime
    this.workspace = workspace || process.cwd()
    this.sessionId = String(sessionId || 'default')
    this.now = now
    this.lastAction = null
    this.observation = new ObservationCache({ runtime, workspace: this.workspace })
    this.taskPool = new TaskPool({
      now,
      onCancelJob: async (jobId) => valueOf(await runtime.invoke('job_cancel', { jobId }, { internal: true })),
    })
    this.memory = new SessionMemory({ workspace: this.workspace, sessionId: this.sessionId })
    this.scriptRunner = new ScriptRunner({ runtime, observation: this.observation, taskPool: this.taskPool })
    this.rootTools = createRootTools({
      runtime, observation: this.observation, taskPool: this.taskPool, memory: this.memory, scriptRunner: this.scriptRunner,
    })
    this.startedAt = now()
    this.observation.start()
  }

  stop () {
    this.observation.stop()
  }

  async waitEvent (args = {}) {
    const timeoutSeconds = Math.max(0, Math.min(30, Number(args.timeoutSeconds ?? 10)))
    const r = await this.runtime.invoke('wait_events', { timeoutSeconds, limit: args.limit ?? 20 }, {})
    const value = r.ok ? r.value : { ok: false, error: r.error }
    return obsEnvelope(this.observation, { ok: r.ok, tool: 'wait_event', ...value, lastAction: this._lastActionView(), infoTxt: r.infoTxt || [] })
  }

  _lastActionView () {
    if (!this.lastAction) return null
    return { ...this.lastAction, ageMs: Math.max(0, this.now() - this.lastAction.at) }
  }

  async _stateBefore () {
    await this.observation.ensure(1000)
    let snap = this.observation.snapshot()
    if (snap?.health == null) {
      try { snap = await this.observation.refresh() } catch { /* keep partial */ }
    }
    return snap || this.observation.snapshot()
  }

  async _dropsFor (args = {}) {
    let target = null
    if (Array.isArray(args.positions) && args.positions[0]?.length >= 3) target = args.positions[0].slice(0, 3)
    else if (Number.isFinite(Number(args.x)) && Number.isFinite(Number(args.y)) && Number.isFinite(Number(args.z))) target = [Number(args.x), Number(args.y), Number(args.z)]
    try {
      const q = await this.runtime.invoke('query_entities', { radius: 16, limit: 100 }, { internal: true })
      const raw = q?.value ?? q ?? {}
      const items = itemDropsFrom(raw, target).filter((d) => d.distance == null || d.distance <= 16)
      return { ok: true, none: items.length === 0, radius: 16, target, items: items.slice(0, 40) }
    } catch (e) {
      return { ok: false, none: null, error: e?.message || String(e) }
    }
  }

  async _watchJob (task, jobId, args, before) {
    if (!this.runtime?.store?.job) return
    const deadline = Date.now() + 10 * 60_000
    while (Date.now() < deadline) {
      let job = null
      try { job = await this.runtime.store.job(jobId) } catch { /* bridge may be gone */ }
      if (job && ['done', 'failed', 'cancelled'].includes(String(job.state))) {
        try {
          const enriched = await this._enrich({ name: task.tool }, args, before, task.result, { jobDone: true, task })
          enriched.delta = { ...(enriched.delta || {}), job: { id: jobId, state: job.state, tool: job.tool || task.tool } }
          task.result = enriched
        } catch { /* best effort */ }
        return
      }
      await new Promise((r) => { const t = setTimeout(r, 500); t.unref?.() })
    }
  }

  async _enrich (spec, args, before, value, { jobDone = false, task = null } = {}) {
    const meta = BY_NAME.get(spec.name) || { category: '' }
    const isAction = meta.category?.includes('/action/') || MINING_TOOLS.has(spec.name)
    if (isAction) {
      try { await this.observation.refresh() } catch { /* keep previous */ }
    }
    const after = this.observation.snapshot()
    const state = stateOf(after)
    const delta = deltaOf(before, after)
    if (MINING_TOOLS.has(spec.name)) {
      const jobId = value?.jobId || value?.value?.jobId || null
      delta.drops = jobId && !jobDone
        ? { ok: true, pending: true, none: null, jobId: String(jobId) }
        : await this._dropsFor(args)
    }
    if (isAction) {
      this.lastAction = {
        tool: spec.name,
        taskId: task?.id || null,
        jobId: task?.jobId || value?.jobId || value?.value?.jobId || null,
        state: task?.state || null,
        at: this.now(),
        drops: delta.drops || null,
        inventory: delta.inventory
          ? { changed: delta.inventory.changed, added: delta.inventory.added, removed: delta.inventory.removed }
          : null,
      }
    }
    if (value && typeof value === 'object') return { ...value, state, delta }
    return { ok: false, state, delta, error: { code: 'empty_tool_result', message: 'tool returned no value' } }
  }

  async invoke (spec, args = {}) {
    // Every response carries a usable observation. Never return a silent null
    // state just because the first background refresh has not finished yet.
    const before = await this._stateBefore()
    const meta = BY_NAME.get(spec.name) || { category: 'minecraft/perception/environment' }
    const kind = meta.category?.includes('/action/') ? 'action' : (meta.category === 'transaction' ? 'transaction' : 'perception')
    const task = this.taskPool.submit({
      tool: spec.name,
      args: args || {},
      group: meta.category,
      run: () => this.runtime.invoke(spec.name, args || {}, {}),
    })
    task.promise = task.promise.then(async (value) => {
      const enriched = await this._enrich(spec, args || {}, before, value, { task })
      task.result = enriched
      const jobId = enriched?.jobId || enriched?.value?.jobId
      if (jobId) void this._watchJob(task, String(jobId), args || {}, before)
      return enriched
    })
    // Perception/transaction calls are short: wait for the real value so the
    // response always has the canonical stateSnapshot/delta envelope. Only
    // action jobs are allowed to return early with taskId + jobId.
    if (kind !== 'action' || SYNC_ACTIONS.has(spec.name)) {
      try { await task.promise } catch { /* task error is surfaced below */ }
    } else {
      await Promise.race([task.promise, new Promise((r) => setTimeout(r, 25))])
    }
    const r = task.state === 'done' ? await task.promise : null
    const resultValue = r?.value && typeof r.value === 'object' && r.value.value && typeof r.value.value === 'object'
      ? r.value.value
      : r?.value
    const state = stateOf(this.observation.snapshot(), { activeJob: task.jobId || null })
    const base = {
      ok: task.state !== 'failed',
      tool: spec.name,
      taskId: task.id,
      state: task.state,
      jobId: task.jobId,
      stateSnapshot: state,
      delta: deltaOf(before, this.observation.snapshot()),
      lastAction: this._lastActionView(),
      ...(r?.stateSnapshot ? { stateSnapshot: r.stateSnapshot } : {}),
      ...(r?.delta ? { delta: r.delta } : {}),
      ...(r?.ok === false ? { error: r.error } : {}),
      ...(task.error ? { error: task.error } : {}),
      ...(resultValue && typeof resultValue === 'object' ? { result: resultValue } : {}),
      ...(Array.isArray(resultValue?.entities) ? { entities: resultValue.entities } : {}),
      infoTxt: r?.infoTxt || [],
    }
    return obsEnvelope(this.observation, base)
  }

  async rootTool (name, args = {}) {
    const tool = this.rootTools[name]
    if (!tool) return { ok: false, error: 'unknown_root_tool', tool: name }
    return tool.execute(args, {})
  }
}
