/**
 * ZFF MC / tool-core/inventory.mjs — M1 inventory capacity service.
 *
 * The Bridge owns the authoritative numbers (`inventory_capacity`, 36 player slots). The
 * fallback from `inventory_slots` exists for a client running an older Bridge build; it uses
 * each slot's `maxStackSize` (or 64 when the bridge predates that field).
 *
 * Capacity rule (M1): free space in existing matching stacks + free slots × max stack size.
 * `usedSlots == 36` alone is not "inventory full" for a target item.
 */
export function normalizeItemId (raw) {
  const s = String(raw == null ? '' : raw).trim()
  if (!s) return null
  return s.includes(':') ? s : `minecraft:${s}`
}

const clampInt = (v, min, max, fallback) => {
  const n = Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.trunc(n)))
}

export class InventoryService {
  constructor ({ store, emergency = null, log = null } = {}) {
    this.store = store
    this.emergency = emergency
    this.log = log || (() => {})
  }

  async slots () {
    const r = await this.store.rpc('inventory_slots', {}, 3)
    return Array.isArray(r?.slots) ? r.slots : []
  }

  /**
   * @returns {Promise<{ok:true,item:string,requested:number,maxStackSize:number,usedSlots:number,
   *   freeSlots:number,matchingPartialCapacity:number,totalCapacity:number,neededSlots:number,
   *   canAccept:boolean,canAcceptCount:number,inventoryFull:boolean,source:string}>}
   */
  async capacity (itemId, count = 1) {
    const item = normalizeItemId(itemId)
    const wanted = clampInt(count, 1, 2304, 1)
    if (!item) return { ok: false, error: 'bad_item', message: 'item_id is required' }
    try {
      const r = await this.store.rpc('inventory_capacity', { item_id: item, count: wanted }, 3)
      if (r && typeof r === 'object' && r.ok !== false && r.canAccept !== undefined) {
        return this._normalize(r, item, wanted, 'bridge')
      }
    } catch { /* old bridge: fall back to inventory_slots */ }
    return await this._fromSlots(item, wanted)
  }

  async _fromSlots (item, wanted) {
    const slots = await this.slots()
    let freeSlots = 0
    let matching = 0
    let maxStack = 64
    for (const slot of slots) {
      const id = String(slot?.id ?? 'minecraft:air')
      const n = Number(slot?.count || 0)
      const slotMax = Math.max(1, Number(slot?.maxStackSize) || 64)
      if (n <= 0 || id === 'minecraft:air') {
        freeSlots++
        continue
      }
      if (normalizeItemId(id) === item) {
        maxStack = slotMax
        matching += Math.max(0, slotMax - n)
      }
    }
    const totalCapacity = matching + freeSlots * maxStack
    return this._normalize({
      ok: true,
      item,
      requested: wanted,
      maxStackSize: maxStack,
      usedSlots: 36 - freeSlots,
      freeSlots,
      matchingPartialCapacity: matching,
      totalCapacity,
      neededSlots: Math.ceil(Math.max(0, wanted - matching) / maxStack),
      canAccept: wanted <= totalCapacity,
      canAcceptCount: totalCapacity,
    }, item, wanted, 'slots')
  }

  _normalize (r, item, wanted, source) {
    const maxStackSize = Math.max(1, Number(r.maxStackSize) || 64)
    const freeSlots = Math.max(0, Number(r.freeSlots) || 0)
    const matching = Math.max(0, Number(r.matchingPartialCapacity ?? r.stackCapacity) || 0)
    const total = Number(r.totalCapacity ?? (matching + freeSlots * maxStackSize)) || 0
    const canAccept = r.canAccept !== undefined ? r.canAccept === true : wanted <= total
    return {
      ok: true,
      item,
      requested: wanted,
      maxStackSize,
      usedSlots: Number.isFinite(Number(r.usedSlots)) ? Number(r.usedSlots) : 36 - freeSlots,
      freeSlots,
      matchingPartialCapacity: matching,
      stackCapacity: matching,
      totalCapacity: total,
      canAcceptCount: Number(r.canAcceptCount ?? total) || 0,
      neededSlots: Number(r.neededSlots ?? Math.ceil(Math.max(0, wanted - matching) / maxStackSize)) || 0,
      canAccept,
      inventoryFull: !canAccept,
      unknownItem: r.unknownItem === true,
      source,
    }
  }

  /** Preflight for a known item (collect_item / craft / container_move). */
  async preflight (itemId, count = 1, tool = 'tool') {
    const cap = await this.capacity(itemId, count)
    if (cap.ok && cap.canAccept) {
      this.emergency?.clearInventoryFull?.()
      return { ok: true, capacity: cap }
    }
    const detail = {
      item: normalizeItemId(itemId),
      count: clampInt(count, 1, 2304, 1),
      freeSlots: cap.freeSlots ?? null,
      neededSlots: cap.neededSlots ?? null,
      stackCapacity: cap.matchingPartialCapacity ?? null,
      usedSlots: cap.usedSlots ?? null,
      maxStackSize: cap.maxStackSize ?? null,
    }
    this.emergency?.noteInventoryFull?.(detail.item, `cannot ${tool} ${detail.item} x${detail.count} (freeSlots ${detail.freeSlots ?? '?'}, needed ${detail.neededSlots ?? '?'})`)
    return {
      ok: false,
      error: 'precondition_failed',
      reason: 'inventory_full',
      detail,
      capacity: cap,
    }
  }

  /** Preflight for fishing: fish loot must be able to enter a free slot or an existing fish stack. */
  async preflightFish (tool = 'fish') {
    const ids = ['minecraft:cod', 'minecraft:salmon', 'minecraft:pufferfish', 'minecraft:tropical_fish']
    for (const id of ids) {
      const cap = await this.capacity(id, 1)
      if (cap.ok && cap.canAccept) {
        this.emergency?.clearInventoryFull?.()
        return { ok: true, capacity: cap }
      }
    }
    const cap = await this.capacity('minecraft:cod', 1)
    const detail = {
      item: 'fish',
      count: 1,
      freeSlots: cap.freeSlots ?? 0,
      neededSlots: 1,
      stackCapacity: 0,
      usedSlots: cap.usedSlots ?? 36,
      maxStackSize: cap.maxStackSize ?? 64,
    }
    this.emergency?.noteInventoryFull?.('fish', `cannot ${tool}: no free slot or fish stack space`)
    return { ok: false, error: 'precondition_failed', reason: 'inventory_full', detail, capacity: cap }
  }

  /** Preflight for chests/trades: require at least one free slot (output item is unknown). */
  async preflightAny (tool = 'tool') {
    const cap = await this.capacity('minecraft:stone', 1)
    if (cap.ok && cap.freeSlots > 0) {
      this.emergency?.clearInventoryFull?.()
      return { ok: true, capacity: cap }
    }
    const detail = {
      item: '(any)',
      count: 1,
      freeSlots: 0,
      neededSlots: 1,
      stackCapacity: 0,
      usedSlots: 36,
      maxStackSize: 64,
    }
    this.emergency?.noteInventoryFull?.('(any)', `cannot ${tool}: inventory is full (freeSlots 0)`)
    return { ok: false, error: 'precondition_failed', reason: 'inventory_full', detail, capacity: cap }
  }

  /** Item entities with the exact id inside radius. Used by collect_item preflight. */
  async findItems (radius, itemId) {
    const wanted = normalizeItemId(itemId)
    const r = await this.store.rpc('entity_query', { radius, type: 'minecraft:item', limit: 200 }, 5)
    const entities = Array.isArray(r?.entities) ? r.entities : []
    const hits = []
    let total = 0
    for (const e of entities) {
      const stack = e?.item
      if (!stack || normalizeItemId(stack.id) !== wanted) continue
      const n = Math.max(1, Number(stack.count) || 1)
      total += n
      hits.push(e)
    }
    return { ok: true, total, hits, truncated: r?.truncated === true, scanned: entities.length }
  }
}
