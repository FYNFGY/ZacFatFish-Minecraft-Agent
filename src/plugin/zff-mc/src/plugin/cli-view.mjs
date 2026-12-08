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
const RESULT_CHARS = 600
const RESULT_ITEMS = 120
const RESULT_SKIP = new Set([
  'stateSnapshot', 'scanSurface', 'surfaceScan', 'areaScan', 'reachability',
  'layerFoot', 'world', 'inventoryDetail', 'player', 'infoTxt', 'cleared',
  'interrupt', 'bridge', 'screen',
])

const number = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
}

const compactValue = (v, depth = 0) => {
  if (v === null || v === undefined) return v
  if (typeof v === 'number' || typeof v === 'boolean') return v
  if (typeof v === 'string') return v.length > RESULT_CHARS ? v.slice(0, RESULT_CHARS) + '...' : v
  if (depth > 4) return undefined
  if (Array.isArray(v)) {
    return v.slice(0, RESULT_ITEMS).map((x) => compactValue(x, depth + 1))
  }
  if (typeof v === 'object') {
    const out = {}
    for (const [k, val] of Object.entries(v)) {
      if (RESULT_SKIP.has(k)) continue
      const c = compactValue(val, depth + 1)
      if (c !== undefined) out[k] = c
    }
    return out
  }
  return undefined
}

const containerCandidate = (raw) => {
  if (!raw || typeof raw !== 'object') return null
  if (raw.result && typeof raw.result === 'object' && !Array.isArray(raw.result)) return raw.result
  if (raw.result?.result && typeof raw.result.result === 'object') return raw.result.result
  if (raw.result?.value && typeof raw.result.value === 'object') return raw.result.value
  if (raw.value && typeof raw.value === 'object') return raw.value
  return raw
}

const slotTriple = (s, i, useInvSlot = false) => {
  const item = s && typeof s === 'object' && s.item && typeof s.item === 'object' ? s.item : s
  return {
    index: number(s?.[useInvSlot ? 'invSlot' : 'index'] ?? s?.index ?? s?.invSlot ?? i),
    id: String(item?.id ?? 'minecraft:air'),
    count: number(item?.count) ?? 0,
  }
}

const partitionSlots = (slots) => {
  const playerInventory = []
  const container_opened = []
  for (let i = 0; i < (Array.isArray(slots) ? slots.length : 0); i++) {
    const s = slots[i]
    const triple = slotTriple(s, i, false)
    if (!triple || triple.id === 'minecraft:air' || triple.count <= 0) continue
    if (s?.playerInventory === true) playerInventory.push(triple)
    else container_opened.push(triple)
  }
  return { playerInventory, container_opened }
}

/** Container tools own large slot snapshots; return indexed triples, never menu/title metadata. */
const compactContainerResult = (raw, tool) => {
  const v = containerCandidate(raw)
  if (!v || typeof v !== 'object') return null
  if (tool === 'container_move') {
    const before = v.before && typeof v.before === 'object' ? v.before : {}
    const from = before.from && typeof before.from === 'object' ? before.from : null
    const to = before.to && typeof before.to === 'object' ? before.to : null
    const slots = v.after?.slots || v.immediate?.slots || v.slots
    const opening = partitionSlots(slots)
    const out = {
      moved: number(v.moved) ?? 0,
      verified: v.verified === true,
      changedCount: Array.isArray(v.changed) ? v.changed.length : 0,
      ...opening,
    }
    if (v.warning) out.warning = String(v.warning).slice(0, MESSAGE_CHARS)
    if (from) out.from = { index: number(from.index), containerSlot: number(from.containerSlot), count: number(from.item?.count) ?? 0 }
    if (to) out.to = { index: number(to.index), containerSlot: number(to.containerSlot) }
    return out
  }
  if (tool === 'container_read' || tool === 'container_open') {
    return partitionSlots(v.slots)
  }
  if (tool === 'inventory_slots') {
    const slots = Array.isArray(v.slots) ? v.slots : []
    return {
      playerInventory: slots
        .map((s, i) => slotTriple(s, i, true))
        .filter((s) => s.id !== 'minecraft:air' && s.count > 0)
        .slice(0, 36),
    }
  }
  return null
}

const compactResult = (raw, tool = null) => {
  const special = tool && ['container_move', 'container_read', 'container_open', 'inventory_slots'].includes(tool)
    ? compactContainerResult(raw, tool)
    : null
  if (special) return special
  if (!raw || typeof raw !== 'object') return null
  const candidates = [
    raw?.result, raw?.result?.result, raw?.result?.value,
    raw?.value, raw?.job?.result, raw,
  ]
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') continue
    const cleaned = compactValue(candidate)
    if (!cleaned || typeof cleaned !== 'object') continue
    const useful = Object.keys(cleaned).filter((k) => !['ok', 'jobId', 'tool', 'state'].includes(k))
    if (!useful.length) continue
    // Avoid returning the same player/world object as a duplicate result.
    if (cleaned.player && useful.length === 1) continue
    return cleaned
  }
  return null
}

const rootsOf = (raw, playerState) => {
  const roots = []
  const push = (v) => {
    if (!v || typeof v !== 'object' || roots.includes(v)) return
    roots.push(v)
  }
  const pushTree = (v) => {
    if (!v || typeof v !== 'object') return
    // The loop envelope's top-level player/state is often the observation snapshot taken
    // BEFORE the call. The actual tool result is nested under result/value and is fresh.
    push(v?.result?.result)
    push(v?.result?.value)
    push(v?.result)
    push(v?.value)
    push(v?.job?.result)
    push(v?.job)
    push(v?.state)
    push(v)
    push(v?.snapshot)
    push(v?.stateSnapshot)
  }
  pushTree(playerState)
  pushTree(raw)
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
  let used = number(inv.usedSlots ?? inv.used)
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
 * @param {object|null} [o.raw] raw tool/job result; never returned directly
 * @param {object|null} [o.playerState] extra get_state result
 * @param {object|null} [o.connection] status/instances metadata
 * @param {boolean} [o.freshPlayerOnly] use only playerState, never the action's old player
 */
export function buildCliView (o = {}) {
  const roots = rootsOf(o.raw, o.playerState)
  const playerRoots = o.freshPlayerOnly ? rootsOf(null, o.playerState) : roots
  const rawPlayer = firstPlayer(playerRoots)
  const player = compactPlayer(rawPlayer)
  const inventory = compactInventory(firstInventory(playerRoots, rawPlayer))
  const result = compactResult(o.raw, o.tool)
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
  if (result) view.result = result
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

/**
 * Compact game-tool view: current player state plus the tool's own result.
 * `result` is still bounded and has automatic terrain/entity snapshots stripped;
 * it is not removed wholesale because each tool has different useful output.
 */
export function buildPlayerView (o = {}) {
  const roots = rootsOf(o.raw, o.playerState)
  const playerRoots = o.freshPlayerOnly ? rootsOf(null, o.playerState) : roots
  const rawPlayer = firstPlayer(playerRoots)
  const player = compactPlayer(rawPlayer)
  const inventory = compactInventory(firstInventory(playerRoots, rawPlayer))
  const result = compactResult(o.raw, o.tool)
  const unverifiedMove = o.tool === 'container_move' && result && result.verified === false
  const view = {
    ok: o.ok === true && !unverifiedMove,
    tool: String(o.tool || ''),
    player,
    inventory,
  }
  if (result) view.result = result
  if (o.jobId) view.jobId = String(o.jobId)
  if (o.state) view.state = String(o.state)
  if (o.error) view.error = String(o.error)
  else if (unverifiedMove) view.error = 'container_move_unverified'
  if (o.message) view.message = String(o.message).slice(0, MESSAGE_CHARS)
  else if (unverifiedMove && result.warning) view.message = String(result.warning).slice(0, MESSAGE_CHARS)
  return view
}

export { compactInventory, compactPlayer, infoTexts }

