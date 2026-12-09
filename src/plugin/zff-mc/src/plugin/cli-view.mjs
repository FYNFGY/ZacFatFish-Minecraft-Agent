/**
 * Ph11 CLI view.
 *
 * State is a numeric pair array. Inventory slots are the only slot representation:
 * { index, id, count, durability? }. Tool results are shaped by tool, not wholesale.
 * Automatic observation snapshots, menu metadata and component previews never leak
 * into ordinary slots.
 */

const PLAYER_NUMERIC = [
  'health', 'maxHealth', 'maxHp', 'food', 'saturation', 'air', 'maxAir',
  'x', 'y', 'z', 'selectedSlot',
]
const PLAYER_FLAGS = ['alive', 'onGround', 'inWater', 'underWater', 'sleeping']
const INFO_MAX = 8
const INFO_CHARS = 160
const MESSAGE_CHARS = 300
const RESULT_CHARS = 600
const RESULT_ITEMS = 120
const RESULT_SKIP = new Set([
  'stateSnapshot', 'scanSurface', 'surfaceScan', 'areaScan', 'reachability',
  'layerFoot', 'world', 'inventoryDetail', 'player', 'infoTxt', 'cleared',
  'interrupt', 'bridge', 'screen', 'inventory', 'observation', 'entities', 'slots',
])

const number = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
}

const flag = (v) => (v === true || v === 1 ? 1 : 0)

const compactValue = (v, depth = 0) => {
  if (v === null || v === undefined) return v
  if (typeof v === 'number' || typeof v === 'boolean') return v
  if (typeof v === 'string') return v.length > RESULT_CHARS ? v.slice(0, RESULT_CHARS) + '...' : v
  if (depth > 4) return undefined
  if (Array.isArray(v)) return v.slice(0, RESULT_ITEMS).map((x) => compactValue(x, depth + 1))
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

const rootsOf = (raw, playerState) => {
  const roots = []
  const push = (v) => {
    if (!v || typeof v !== 'object' || roots.includes(v)) return
    roots.push(v)
  }
  const pushTree = (v) => {
    if (!v || typeof v !== 'object') return
    push(v?.result?.result)
    push(v?.result?.value)
    push(v?.result)
    push(v?.value)
    push(v?.job?.result)
    push(v?.job)
    push(v?.snapshot)
    push(v)
  }
  pushTree(playerState)
  pushTree(raw)
  return roots
}

const firstPlayer = (roots) => {
  for (const r of roots) {
    if (r?.player && typeof r.player === 'object') return r.player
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

const entityTriples = (roots) => {
  let list = null
  for (const r of roots) {
    if (Array.isArray(r?.entities)) { list = r.entities; break }
    if (Array.isArray(r?.observation?.entities)) { list = r.observation.entities; break }
  }
  if (!Array.isArray(list)) return []
  return list.slice(0, RESULT_ITEMS).map((e) => {
    const pos = e?.position || e?.pos || []
    return {
      id: String(e?.id ?? e?.type ?? ''),
      life: number(e?.life ?? e?.health ?? e?.hp) ?? 0,
      position: [
        number(pos?.[0] ?? e?.x) ?? 0,
        number(pos?.[1] ?? e?.y) ?? 0,
        number(pos?.[2] ?? e?.z) ?? 0,
      ],
    }
  }).filter((e) => e.id)
}

const slotView = (s, i, useInvSlot = false) => {
  const item = s && typeof s === 'object' && s.item && typeof s.item === 'object' ? s.item : s
  const maxDamage = number(item?.maxDamage) ?? 0
  const damage = number(item?.damage) ?? 0
  const rawDurability = item?.durability ?? item?.remaining ?? (maxDamage > 0 ? maxDamage - damage : null)
  const durability = number(rawDurability)
  const out = {
    index: number(s?.[useInvSlot ? 'invSlot' : 'index'] ?? s?.index ?? s?.invSlot ?? i) ?? i,
    id: String(item?.id ?? 'minecraft:air'),
    count: number(item?.count) ?? 0,
  }
  if (maxDamage > 0 && durability !== null) out.durability = durability
  return out
}

const slotList = (slots, useInvSlot = false) => {
  if (!Array.isArray(slots)) return []
  return slots
    .map((s, i) => slotView(s, i, useInvSlot))
    .filter((s) => s.id !== 'minecraft:air' && s.count > 0)
    .sort((a, b) => a.index - b.index)
}

const inventoryView = (inv) => {
  if (!inv) return null
  const rawSlots = Array.isArray(inv.slots) ? inv.slots : (Array.isArray(inv.items) ? inv.items : [])
  const slots = slotList(rawSlots)
  const used = number(inv.usedSlots ?? inv.used) ?? slots.length
  const total = number(inv.totalSlots ?? inv.total) ?? 36
  const free = number(inv.freeSlots) ?? Math.max(0, total - used)
  const full = inv.full === true || inv.inventoryFull === true || (total > 0 && used >= total)
  return {
    used,
    total,
    free,
    full: flag(full),
    fullness: total > 0 ? Math.round((used / total) * 100) / 100 : 0,
    slots,
  }
}

const compactPlayer = (p) => {
  if (!p) return null
  const out = {}
  for (const k of [...PLAYER_NUMERIC, ...PLAYER_FLAGS, 'dimension', 'gameMode']) {
    if (p[k] === undefined || p[k] === null) continue
    out[k] = typeof p[k] === 'number' ? number(p[k]) : p[k]
  }
  return out
}

const statePairs = (p) => {
  if (!p) return []
  const out = []
  for (const k of PLAYER_NUMERIC) {
    const v = number(p[k])
    if (v !== null) out.push([k, v])
  }
  for (const k of PLAYER_FLAGS) {
    if (p[k] !== undefined) out.push([k, flag(p[k])])
  }
  if (p.openness !== undefined) {
    const v = number(p.openness)
    if (v !== null) out.push(['openness', v])
  }
  return out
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

const candidate = (raw) => {
  if (!raw || typeof raw !== 'object') return null
  if (raw.result && typeof raw.result === 'object' && !Array.isArray(raw.result)) return raw.result
  if (raw.result?.result && typeof raw.result.result === 'object') return raw.result.result
  if (raw.result?.value && typeof raw.result.value === 'object') return raw.result.value
  if (raw.value && typeof raw.value === 'object') return raw.value
  return raw
}

const successOf = (v) => {
  if (!v || typeof v !== 'object') return 0
  if (v.success !== undefined) return flag(v.success)
  if (v.ok !== undefined) return flag(v.ok)
  return 0
}

const containerView = (raw, tool) => {
  const v = candidate(raw)
  if (!v || typeof v !== 'object') return null
  if (tool === 'container_move') {
    const success = v.success !== undefined
      ? flag(v.success)
      : (v.ok !== false && v.verified !== false && !(v.moved === 0 && v.warning)) ? 1 : 0
    return { success }
  }
  if (tool === 'container_open' || tool === 'container_read') {
    const rawSlots = Array.isArray(v.slots) ? v.slots : []
    const container_opened = []
    for (let i = 0; i < rawSlots.length; i++) {
      if (rawSlots[i]?.playerInventory === true) continue
      const s = slotView(rawSlots[i], i, false)
      if (s.id !== 'minecraft:air' && s.count > 0) container_opened.push(s)
    }
    const carried = v.carried && typeof v.carried === 'object'
      ? { id: String(v.carried.id ?? 'minecraft:air'), count: number(v.carried.count) ?? 0 }
      : { id: 'minecraft:air', count: 0 }
    return {
      slotCount: number(v.slotCount) ?? rawSlots.length,
      carried,
      container_opened,
      truncated: flag(v.truncated === true),
    }
  }
  if (tool === 'inventory_slots') {
    return { playerInventory: slotList(Array.isArray(v.slots) ? v.slots : [], true) }
  }
  return null
}

const craftView = (raw) => {
  const v = candidate(raw)
  if (!v || typeof v !== 'object') return null
  const rawItems = Array.isArray(v.items) ? v.items : (v.item ? [v.item] : [])
  const items = rawItems.map((x, i) => slotView(x, i, false)).filter((x) => x.id !== 'minecraft:air' && x.count > 0)
  return { success: successOf(v), ...(items.length > 1 ? { items } : (items[0] ? { item: items[0] } : {})) }
}

const movementView = (raw) => {
  const v = candidate(raw)
  if (!v || typeof v !== 'object') return null
  const out = {}
  if (v.success !== undefined) out.success = flag(v.success)
  if (v.state !== undefined) out.state = String(v.state)
  if (v.distanceLeft !== undefined) out.distanceLeft = number(v.distanceLeft)
  return Object.keys(out).length ? out : null
}

const asciiLayerView = (raw) => {
  const v = candidate(raw)
  if (!v || !Array.isArray(v.ids)) return null
  const symbolById = new Map()
  const idBySymbol = new Map()
  const symbolFor = (id) => {
    if (!id || id === 'minecraft:air' || id.endsWith(':air')) return '.'
    if (symbolById.has(id)) return symbolById.get(id)
    const path = String(id).includes(':') ? String(id).split(':').pop() : String(id)
    const base = (path.match(/[a-z]/i)?.[0] || 'X').toUpperCase()
    let symbol = base
    let n = 2
    while (idBySymbol.has(symbol) && idBySymbol.get(symbol) !== id) symbol = base + n++
    symbolById.set(id, symbol)
    idBySymbol.set(symbol, id)
    return symbol
  }
  const map = v.ids.map((row) => (Array.isArray(row) ? row : []).map(symbolFor).join(''))
  const legend = [...idBySymbol.entries()]
    .map(([symbol, id]) => `${symbol}=${String(id).replace(/^minecraft:/, '')}`)
    .join(' ')
  return {
    y: number(v.y) ?? null,
    origin: Array.isArray(v.origin) ? v.origin.slice(0, 2) : null,
    legend,
    map,
  }
}

const compactResult = (raw, tool = null) => {
  if (!tool || tool === 'get_state') return null
  if (tool === 'query_layer' || tool === 'query_layer_foot') return asciiLayerView(raw)
  if (['container_move', 'container_open', 'container_read', 'inventory_slots'].includes(tool)) {
    return containerView(raw, tool)
  }
  if (tool === 'craft') return craftView(raw)
  if (['path_to', 'walk_to', 'walk', 'batch'].includes(tool)) return movementView(raw)
  if (tool === 'place_block') {
    const v = candidate(raw)
    return { success: successOf(v) }
  }
  if (!raw || typeof raw !== 'object') return null
  const candidates = [raw?.result, raw?.result?.result, raw?.value, raw?.job?.result, raw]
  for (const c of candidates) {
    if (!c || typeof c !== 'object') continue
    const cleaned = compactValue(c)
    if (!cleaned || typeof cleaned !== 'object') continue
    const keys = Object.keys(cleaned)
    if (!keys.length) continue
    if (keys.every((k) => ['ok', 'jobId', 'state', 'tool'].includes(k))) continue
    return cleaned
  }
  return null
}

/** Control/status view; game tools use buildPlayerView. */
export function buildCliView (o = {}) {
  const roots = rootsOf(o.raw, o.playerState)
  const rawPlayer = firstPlayer(roots)
  const view = {
    ok: o.ok === true,
    tool: String(o.tool || ''),
    player: compactPlayer(rawPlayer),
    inventory: inventoryView(firstInventory(roots, rawPlayer)),
    infoTxt: infoTexts(roots),
  }
  if (o.jobId) view.jobId = String(o.jobId)
  if (o.jobState) view.jobState = String(o.jobState)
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

/** Ph11 game-tool view: state pairs + one inventory + tool-specific result. */
export function buildPlayerView (o = {}) {
  const roots = rootsOf(o.raw, o.playerState)
  const playerRoots = o.freshPlayerOnly ? rootsOf(null, o.playerState) : roots
  const rawPlayer = firstPlayer(playerRoots)
  const inventory = inventoryView(firstInventory(playerRoots, rawPlayer))
  const result = compactResult(o.raw, o.tool)
  const entities = entityTriples(roots)
  const info = infoTexts(roots)
  const view = {
    ok: flag(o.ok),
    tool: String(o.tool || ''),
    state: statePairs(rawPlayer),
    dimension: rawPlayer?.dimension ?? null,
    inventory,
  }
  if (info.length) view.infoTxt = info
  if (o.tool === 'get_state' && entities.length) view.observation = { entities }
  if (result) view.result = result
  if (o.jobId) view.jobId = String(o.jobId)
  if (o.jobState) view.jobState = String(o.jobState)
  if (o.error) view.error = String(o.error)
  if (o.message) view.message = String(o.message).slice(0, MESSAGE_CHARS)
  return view
}

const compactInventory = inventoryView

export { compactInventory, compactPlayer, infoTexts }
