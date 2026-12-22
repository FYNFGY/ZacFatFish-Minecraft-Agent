/**
 * ZFF MC / src/loop/observation.mjs
 *
 * Background observation cache. Tool calls never wait for a full sensory scan:
 * the latest cached snapshot is attached to every response. A slow refresh runs
 * separately at ~1 Hz and can never block an action.
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const PERCEPTION = new Set([
  'get_state', 'env_read', 'query_env_info', 'scan_area', 'scan_connected', 'scan_surface',
  'block_query', 'query_layer', 'query_layer_foot', 'reachable_synthese', 'collision_query',
  'light_map', 'ghosts', 'ore_log', 'query_entities', 'query', 'entity_query', 'query_xaero_map',
  'track_entity', 'triangulate', 'hotbar', 'inventory_slots', 'damage_log', 'combat_status',
  'bow_probe', 'recipe_lookup', 'tool_usage',
])

const READONLY_RE = /^(query|get|read|scan|env|status|info|list|probe|find|lookup|recipe|trades|inventory|hotbar|damage|combat|item|thirst|temperature)/i
const ACTION_RE = /^(mine|place|use|craft|kill|combat_attack|path|walk|dig|collect|loot|eat|fish|trade_|container_move|delete|drop|dump|throw|tower|boat|mlg|torch|save|resync)/i

function isPerceptionTool (name) {
  return PERCEPTION.has(name) || (READONLY_RE.test(name) && !ACTION_RE.test(name))
}

const EMPTY = Object.freeze({
  player: null,
  alive: null,
  dead: null,
  health: null,
  maxHp: null,
  food: null,
  saturation: null,
  position: null,
  dimension: null,
  gameMode: null,
  movementStuck: null,
  weather: null,
  gameTime: null,
  realTime: new Date().toISOString(),
  reachability: null,
  scanSurface: null,
  entities: null,
  inventory: null,
  extendable: {},
})

function valueOf (r) {
  if (!r) return null
  if (r.ok === false) return null
  const v = r.value
  return v && typeof v === 'object' && v.value && typeof v.value === 'object' ? v.value : v
}

export class ObservationCache {
  constructor ({ runtime, workspace, intervalMs = 1000, script = null } = {}) {
    this.runtime = runtime
    this.workspace = workspace
    this.intervalMs = Math.max(250, Number(intervalMs) || 1000)
    this.scriptPath = script || path.join(workspace || process.cwd(), '.zff', 'observe.mjs')
    this.snapshotValue = { ...EMPTY, realTime: new Date().toISOString() }
    this.timer = null
    this.firstRefresh = null
    this.refreshing = false
    this.scriptCache = null
    this.lastError = null
  }

  start () {
    if (this.timer) return
    this.timer = setInterval(() => { void this.refresh() }, this.intervalMs)
    this.timer.unref?.()
    if (!this.firstRefresh) this.firstRefresh = this.refresh()
  }

  async ensure (timeoutMs = 200) {
    if (!this.firstRefresh) this.firstRefresh = this.refresh()
    await Promise.race([
      this.firstRefresh,
      new Promise((resolve) => { const t = setTimeout(resolve, Math.max(0, Number(timeoutMs) || 0)); t.unref?.() }),
    ])
    return this.snapshot()
  }

  stop () {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  snapshot () {
    return { ...this.snapshotValue, realTime: new Date().toISOString() }
  }

  async refresh () {
    if (this.refreshing || !this.runtime) return this.snapshot()
    this.refreshing = true
    try {
      const call = (name, args, timeout) => this.runtime.invoke(name, args || {}, { internal: true }).then(valueOf).catch(() => null)
      const [state, env, scan, entities, inv, reach] = await Promise.all([
        call('get_state', { compact: true }),
        call('query_env_info', {}),
        call('scan_surface', { radius: 8 }),
        call('query_entities', { radius: 64, limit: 200 }),
        call('inventory_slots', {}),
        call('reachable_synthese', {}),
      ])
      const p = state?.player || {}
      const w = env || {}
      const alive = p.alive ?? null
      this.snapshotValue = {
        player: {
          name: p.name ?? null,
          health: p.health ?? null,
          maxHp: p.maxHealth ?? p.maxHp ?? null,
          food: p.food ?? null,
          saturation: p.saturation ?? null,
          x: p.x ?? null, y: p.y ?? null, z: p.z ?? null,
          dimension: p.dimension ?? w.dimension ?? state?.world?.dimension ?? null,
          gameMode: p.gameMode ?? null,
          alive,
          dead: alive == null ? null : !alive,
        },
        alive,
        dead: alive == null ? null : !alive,
        weather: w.weather ?? w.raining ?? null,
        gameTime: w.gameTime ?? w.time ?? w.dayTime ?? null,
        realTime: new Date().toISOString(),
        health: p.health ?? null,
        maxHp: p.maxHealth ?? p.maxHp ?? null,
        food: p.food ?? null,
        saturation: p.saturation ?? null,
        position: p.x != null && p.y != null && p.z != null ? [p.x, p.y, p.z] : null,
        dimension: p.dimension ?? w.dimension ?? state?.world?.dimension ?? null,
        gameMode: p.gameMode ?? null,
        movementStuck: state?.movementStuck ?? null,
        reachability: reach || null,
        scanSurface: scan || null,
        entities: entities?.entities ?? entities ?? null,
        inventory: inv ? { slots: inv.slots || [], selected: inv.selected ?? null, usedSlots: p.inventory?.usedSlots ?? null, freeSlots: p.inventory?.freeSlots ?? null } : null,
        extendable: await this.loadExtendable(call),
      }
      this.lastError = null
    } catch (e) {
      this.lastError = String(e?.message || e)
    } finally {
      this.refreshing = false
    }
    return this.snapshot()
  }

  async loadExtendable (call) {
    if (!this.scriptPath || !fs.existsSync(this.scriptPath)) return {}
    try {
      const st = fs.statSync(this.scriptPath)
      if (!this.scriptCache || this.scriptCache.mtimeMs !== st.mtimeMs) {
        const mod = await import(pathToFileURL(this.scriptPath).href + `?v=${st.mtimeMs}`)
        this.scriptCache = { mtimeMs: st.mtimeMs, fn: mod.default || mod.observe || null }
      }
      if (typeof this.scriptCache.fn !== 'function') return {}
      const result = await Promise.race([
        this.scriptCache.fn({
          call: async (name, args) => {
            if (!isPerceptionTool(String(name))) throw new Error(`observe.mjs may only call perception tools: ${name}`)
            return call(name, args)
          },
          snapshot: this.snapshot(),
        }),
        new Promise((_, reject) => { const t = setTimeout(() => reject(new Error('observe.mjs timeout')), 2000); t.unref?.() }),
      ])
      return result && typeof result === 'object' ? result : {}
    } catch (e) {
      return { error: String(e?.message || e) }
    }
  }
}

export { PERCEPTION }
