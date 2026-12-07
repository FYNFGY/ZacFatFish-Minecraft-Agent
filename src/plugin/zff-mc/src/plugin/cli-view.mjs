/**
 * CLI view: the agent sees only what it needs to make the next decision.
 *
 * Hard rule: no blocks, terrain scans, surface maps, reachability maps, entity lists,
 * block queries, inventory slot dumps or raw tool payloads. Those fields caused each
 * `cli` response to be 100 KB+ and exhausted the model context.
 */

const PLAYER_FIELDS = [
  'name', 'x', 'y', 'z', 'blockX', 'blockY', 'blockZ',
  'health', 'maxHealth', 'maxHp', 'food', 'saturation', 'air', 'maxAir',
  'alive', 'onGround', 'inWater', 'underWater', 'sleeping',
  'dimension', 'selectedSlot', 'gameMode',
]

const INFO_MAX = 8
const INFO_CHARS = 160
const MESSAGE_CHARS = 300

const number = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
}

const rootsOf = (raw, playerState) => {
  const roots = []
  const push = (v) => {
    if (!v || typeof v !== 'object' || roots.includes(v)) return
    roots.push(v)
  }
  push(playerState)
  push(raw)
  for (const v of [raw, playerState]) {
    push(v?.result)
    push(v?.value)
    push(v?.job)
    push(v?.state)
    push(v?.snapshot)
    push(v?.stateSnapshot)
    push(v?.result?.result)
    push(v?.result?.value)
  }
  return roots
}

const firstPlayer = (roots) => {
  for (const r of roots) {
    const p = r?.player
    if (p && typeof p === 'object') return p
  }
  return null
}

const firstInventory = (roots, player) => {
  if (player?.inventory && typeof player.inventory === 'object') return player.inventory
  for (const r of roots) {
    if (r?.inventory && typeof r.inventory === 'object') return r.inventory
  }
  return null
}

const compactPlayer = (p) => {
  if (!p) return null
  const out = {}
  for (const k of PLAYER_FIELDS) {
    if (p[k] === undefined || p[k] === null) continue
    out[k] = typeof p[k] === 'number' ? number(p[k]) : p[k]
  }
  return out
}

const compactInventory = (inv) => {
  if (!inv) return null
  let used = number(inv.usedSlots)
  let free = number(inv.freeSlots)
  let total = number(inv.totalSlots ?? inv.total) || 36
  const slots = Array.isArray(inv.slots) ? inv.slots : null
  if (used === null && slots) {
    used = slots.filter((s) => s && s.id && s.id !== 'minecraft:air').length
  }
  if (used === null) used = 0
  if (free === null) free = Math.max(0, total - used)
  const full = inv.inventoryFull === true || (total > 0 && used >= total)
  return {
    usedSlots: used,
    freeSlots: free,
    totalSlots: total,
    full,
    fullness: total > 0 ? Math.round((used / total) * 100) / 100 : 0,
  }
}

const infoTexts = (roots) => {
  const out = []
  const add = (v) => {
    if (typeof v === 'string') out.push(v)
    else if (v && typeof v === 'object') {
      if (typeof v.text === 'string') out.push(v.text)
      else if (typeof v.message === 'string') out.push(v.message)
    }
  }
  for (const r of roots) {
    const list = r?.infoTxt
    if (Array.isArray(list)) for (const x of list) add(x)
    if (Array.isArray(r?.cleared)) for (const x of r.cleared) add(x)
  }
  const seen = new Set()
  return out
    .map((s) => s.replace(/\s+/g, ' ').trim().slice(0, INFO_CHARS))
    .filter((s) => s && !seen.has(s) && seen.add(s))
    .slice(-INFO_MAX)
}

const compactInstance = (i) => {
  if (!i || typeof i !== 'object') return null
  const out = {}
  for (const k of ['id', 'port', 'username', 'player', 'inWorld', 'live', 'mine', 'connected']) {
    if (i[k] !== undefined && i[k] !== null) out[k] = i[k]
  }
  return out
}

/**
 * @param {object} o
 * @param {boolean} o.ok
 * @param {string} o.tool
 * @param {string|null} [o.jobId]
 * @param {string|null} [o.jobState]
 * @param {string|null} [o.error]
 * @param {string|null} [o.message]
 * @param {object|null} [o.raw] raw tool/job result; never returned
 * @param {object|null} [o.playerState] extra get_state result
 * @param {object|null} [o.connection] status/instances metadata
 */
export function buildCliView (o = {}) {
  const roots = rootsOf(o.raw, o.playerState)
  const player = compactPlayer(firstPlayer(roots))
  const inventory = compactInventory(firstInventory(roots, firstPlayer(roots)))
  const state = (o.jobId && (o.raw?.result?.state || o.raw?.job?.state)) || o.jobState || null
  const view = {
    ok: o.ok === true && !['failed', 'cancelled'].includes(String(state || '')),
    tool: String(o.tool || ''),
    player,
    inventory,
    infoTxt: infoTexts(roots),
  }
  if (o.jobId) view.jobId = String(o.jobId)
  if (state) view.state = String(state)
  if (o.error) view.error = String(o.error)
  if (o.message) view.message = String(o.message).slice(0, MESSAGE_CHARS)
  if (o.connection && typeof o.connection === 'object') {
    const c = compactInstance(o.connection)
    if (c) view.connection = c
  }
  if (Array.isArray(o.instances)) {
    view.instances = o.instances.slice(0, 8).map(compactInstance).filter(Boolean)
  }
  return view
}

export { compactInventory, compactPlayer, infoTexts }
