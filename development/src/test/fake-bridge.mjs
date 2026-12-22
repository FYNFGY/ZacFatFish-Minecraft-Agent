#!/usr/bin/env node
/**
 * Deterministic fake ZFF Bridge for M0 CLI/parity tests.
 *
 * It speaks the real loopback contract (`GET /health`, `GET /info`, `POST /rpc`,
 * `GET /jobs/:id`, `POST /jobs/:id/cancel`) and returns stable JSON for every tool the
 * legacy 130-tool surface uses. No Minecraft client and no token logging are involved.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const now = () => Date.now()

export function fakeState (gameDir = process.cwd()) {
  const player = {
    name: 'ParityBot', x: 10.5, y: 64, z: -3.5, yaw: 12.5, pitch: -3,
    blockX: 10, blockY: 64, blockZ: -4,
    health: 20, maxHealth: 20, food: 20, saturation: 5,
    xpLevel: 3, xpProgress: 0.5, onGround: true, inWater: false, underWater: false,
    sleeping: false, bedPos: null, sleepTimer: 0, air: 300, maxAir: 300,
    blockLight: 15, skyLight: 15, headBlockLight: 15, fluidAtFeet: null,
    fluidAtFeetSource: null, dimension: 'minecraft:overworld', selectedSlot: 0,
    mainHand: { id: 'minecraft:stone_pickaxe', count: 1, durability: 100 },
    gameMode: 'survival', alive: true, toolStatus: null,
    inventory: {
      usedSlots: 2, freeSlots: 34,
      items: [
        { id: 'minecraft:stone', count: 12, slot: 0 },
        { id: 'minecraft:bread', count: 3, slot: 1 },
      ],
      hotbar: [
        { id: 'minecraft:stone_pickaxe', count: 1, slot: 0 },
        { id: 'minecraft:stone', count: 12, slot: 1 },
        { id: 'minecraft:bread', count: 3, slot: 2 },
      ],
    },
  }
  return {
    player,
    world: {
      dimension: 'minecraft:overworld', timeOfDay: 6000, day: 3, isDay: true,
      moonPhase: 0, time: 123456, weather: 'clear', raining: false, thundering: false,
      difficulty: 'normal', playerCount: 1, server: 'fake',
    },
    screen: null,
    damage: [],
    ghostCount: 0,
    ghostEvents: [],
    bridge: { version: '0.2.0-test', protocol: 1 },
    env: {
      ok: true, x: 10.5, y: 64, z: -3.5, blockX: 10, blockY: 64, blockZ: -4,
      health: 20, food: 20, air: 300, time: 6000, day: 3, weather: 'clear',
      dimension: 'minecraft:overworld', inWorld: true, staleMs: 50,
      inventory: { used: 2, total: 36, free: 34, freeSlots: 34 },
      monsters: [],
      alerts: [],
      jobs: [],
    },
    entities: [
      {
        id: 101, uuid: '00000000-0000-0000-0000-000000000101', type: 'minecraft:zombie',
        name: 'Zombie', x: 12.5, y: 64, z: -3.5, blockX: 12, blockY: 64, blockZ: -4,
        distance: 2.2, health: 20, maxHealth: 20, bbox: [12, 64, -4, 13, 66, -3],
        vehicle: null, passengers: [],
      },
      {
        id: 102, uuid: '00000000-0000-0000-0000-000000000102', type: 'minecraft:item',
        item: { id: 'minecraft:iron_ingot', count: 4, maxStackSize: 64 },
        name: 'Iron Ingot', x: 9.5, y: 64, z: -3.5, blockX: 9, blockY: 64, blockZ: -4,
        distance: 1.1, health: null, maxHealth: null, bbox: [9, 64, -4, 10, 64.25, -3],
        vehicle: null, passengers: [],
      },
    ],
    inventoryMode: 'normal',
    collectResult: null,
    containerSlots: [
      { index: 0, invSlot: 0, menuSlot: 0, id: 'minecraft:iron_ingot', count: 4, maxStackSize: 64 },
    ],
    calls: {},
    gameDir,
  }
}

const JOB_TOOLS = new Set([
  'path_to', 'path_open', 'path_open_ex', 'walk', 'walk_dir', 'walk_to', 'mine_block',
  'place_block', 'break_entity', 'collect_drops', 'dig_shaft', 'dig_sealed_shaft',
  'branch_mine', 'dig_tunnel', 'combat_attack', 'kill_target_close', 'kill_target_far',
  'escape', 'fish', 'craft', 'loot_chest', 'trade_select', 'place_boat', 'boat_sail',
  'tower', 'mlg_water', 'track_entity', 'watch_damage', 'tree', 'use_item',
])

function blockAt (pos) {
  return {
    pos, id: 'minecraft:air', air: true, loaded: true, collision: [], interaction: [],
  }
}

export function startFakeBridge ({ gameDir = process.cwd(), token = 'parity-token-not-secret', inventoryMode = 'normal', entities = null, collectResult = null, mapInstalled = true } = {}) {
  const state = fakeState(gameDir)
  state.inventoryMode = inventoryMode
  state.mapInstalled = mapInstalled
  if (Array.isArray(entities)) state.entities = entities
  if (collectResult) state.collectResult = collectResult
  const jobs = new Map()
  let jobSeq = 0
  const info = () => ({
    ok: true, player: state.player.name, account: 'ParityBot', inWorld: true,
    gameDir, dimension: state.player.dimension, mode: 'survival',
    bridgeVersion: state.bridge.version, protocol: 1,
    uptimeMs: 1000, mods: [],
  })

  const makeJob = (tool, args, result = null) => {
    const id = `${tool}-${++jobSeq}`
    const job = {
      jobId: id, id, tool, state: 'done', createdAt: now(), startedAt: now(), endedAt: now(),
      progress: { blocksMined: 1, total: 1 }, metrics: { collected: 0, blocksMined: 1, total: 1 },
      result: result || { ok: true, tool }, error: null, args,
    }
    jobs.set(id, job)
    return { ok: true, jobId: id, state: 'running', tool, job: { ...job, state: 'running' } }
  }

  const capacity = (args = {}) => {
    const item = String(args.item_id || args.item || 'minecraft:stone')
    const requested = Math.max(1, Math.min(2304, Number(args.count) || 1))
    const mode = state.inventoryMode
    const freeSlots = mode === 'full' || mode === 'partial' ? 0 : 34
    const matching = mode === 'partial' ? 10 : 0
    const maxStackSize = 64
    const totalCapacity = matching + freeSlots * maxStackSize
    return {
      ok: true, item, requested, maxStackSize,
      usedSlots: 36 - freeSlots, freeSlots,
      matchingPartialCapacity: matching, stackCapacity: matching,
      totalCapacity, canAcceptCount: totalCapacity,
      neededSlots: Math.ceil(Math.max(0, requested - matching) / maxStackSize),
      canAccept: requested <= totalCapacity, inventoryFull: requested > totalCapacity,
    }
  }

  const rpc = (tool, args = {}) => {
    state.calls[tool] = (state.calls[tool] || 0) + 1
    if (tool === 'collect_item') {
      const item = String(args.item_id || 'minecraft:stone')
      const result = state.collectResult || {
        item, collected: 3, requested: args.count || 3, remainingInRange: 0,
        inventoryFull: false, freeSlotsBefore: 34, freeSlotsAfter: 31, ticks: 12, reason: 'done',
      }
      return makeJob(tool, args, result)
    }
    if (tool === 'inventory_capacity') return capacity(args)
    if (JOB_TOOLS.has(tool)) return makeJob(tool, args)
    switch (tool) {
      case 'get_state': {
        // `calls` is fake-harness bookkeeping, not part of the Bridge contract; exposing it makes
        // `parallel`/`get_state` parity race on concurrent call counters.
        const { calls, ...visible } = state
        return { ok: true, ...visible }
      }
      case 'map_status': return { ok: true, installed: state.mapInstalled !== false, minimap: state.mapInstalled !== false, worldmap: state.mapInstalled !== false, available: true, dependency: 'none', worldSession: 1, source: 'fake' }
      case 'query_xaero_map': {
        const a = Math.max(1, Math.min(16, Number(args.a) || 8))
        const blocks = a * 16
        const mode = String(args.mode || 'Full')
        return {
          ok: true, mode, a, chunks: a, blocks,
          ...(mode === 'Layered' ? { y: Number(args.y ?? 64) } : {}),
          center: [10, 64, -4], width: blocks * 16, height: blocks * 16,
          path: 'D:/mc/tmp/zff_map/query_xaero_map.png',
          entities: 3, minHeight: 40, maxHeight: 90, hillshade: true,
          contours: true, contourStep: 5, overwritten: false, generatedAt: 1, source: 'fake',
        }
      }
      case 'env_read': return { ok: true, ...state.env, map: { installed: state.mapInstalled !== false, minimap: state.mapInstalled !== false, worldmap: state.mapInstalled !== false, available: true, dependency: 'none', worldSession: 1 } }
      case 'env_info': return { ok: true, subtitles: [], gameTime: 6000, realTime: 0, weather: 'clear', season: null }
      case 'inventory_slots': {
        let items = state.player.inventory.items.map((it, i) => ({ index: i, invSlot: i, menuSlot: i + 9, id: it.id, count: it.count, maxStackSize: 64, durability: null }))
        if (state.inventoryMode === 'full') {
          items = Array.from({ length: 36 }, (_, i) => ({ index: i, invSlot: i, menuSlot: i + 9, id: 'minecraft:stone', count: 64, maxStackSize: 64, durability: null }))
        } else if (state.inventoryMode === 'partial') {
          items = Array.from({ length: 36 }, (_, i) => ({
            index: i, invSlot: i, menuSlot: i + 9,
            id: i === 0 ? 'minecraft:iron_ingot' : 'minecraft:stone',
            count: i === 0 ? 54 : 64, maxStackSize: 64, durability: null,
          }))
        }
        return { ok: true, selectedSlot: 0, slots: items }
      }
      case 'hotbar': return { ok: true, slots: state.player.inventory.hotbar }
      case 'inventory_swap': return { ok: true, swapped: true, fromSlot: args.fromSlot, hotbarSlot: args.hotbarSlot }
      case 'entity_query': {
        let entities = state.entities
        if (args.type) entities = entities.filter((e) => String(e.type || '').toLowerCase().includes(String(args.type).toLowerCase()))
        return { ok: true, center: [10, 64, -4], entities, count: entities.length, candidates: entities.length, truncated: false, radius: args.radius ?? 16 }
      }
      case 'jobs_list': return { ok: true, jobs: [...jobs.values()] }
      case 'path_status': {
        const j = jobs.get(args.jobId)
        return j ? { ok: true, ...j } : { ok: true, jobId: args.jobId || 'job-1', tool: 'path_to', state: 'done', progress: { distanceLeft: 0 }, metrics: {}, result: { ok: true } }
      }
      case 'job_status': {
        const j = jobs.get(args.jobId)
        return j ? { ok: true, ...j } : { ok: false, error: 'unknown_job', message: 'unknown job id' }
      }
      case 'job_cancel': {
        const j = jobs.get(args.jobId)
        if (!j) return { ok: false, error: 'unknown_job', message: 'unknown job id' }
        j.state = 'cancelled'
        return { ok: true, ...j }
      }
      case 'path_cancel': {
        const j = jobs.get(args.jobId)
        if (!j) return { ok: false, error: 'unknown_job', message: 'unknown job id' }
        j.state = 'cancelled'
        return { ok: true, ...j }
      }
      case 'zff_status': return { ok: true, dist: 0, watchdog: {}, actorId: 'parity', memory: 0, todo: 0, rev: 1, players: ['ParityBot'] }
      case 'zff_todo_add': return { ok: true, id: 'todo-1', title: args.title, status: 'pending', priority: args.priority ?? 5 }
      case 'zff_todo_list': return { ok: true, todos: [] }
      case 'zff_todo_done': return { ok: true, id: args.id, status: 'done' }
      case 'zff_todo_update': return { ok: true, id: args.id, status: args.status || 'running' }
      case 'zff_todo_clear': return { ok: true, cleared: true }
      case 'chat': return { ok: true, sent: true, message: args.message }
      case 'chat_history': return { ok: true, messages: [] }
      case 'command': return { ok: true, sent: true, known: true, command: args.command }
      case 'block_query': {
        const positions = Array.isArray(args.positions) ? args.positions : (args.x != null ? [[args.x, args.y, args.z]] : [])
        return { ok: true, blocks: positions.map(blockAt), count: positions.length }
      }
      case 'collision_query': return { ok: true, blocks: [], count: 0 }
      case 'scan_area': return { ok: true, blocks: [], blockCounts: [], entities: [], truncated: false, bytes: 0 }
      case 'scan_connected': return { ok: true, surface: [], heightMap: [], pits: [], doors: [], containers: [], entities: [] }
      case 'scan_surface': return { ok: true, surface: [], heightMap: [], pits: [], doors: [], containers: [], entities: [] }
      case 'light_map': return { ok: true, darkCells: 0, darkest: 15, cells: [] }
      case 'ghosts': return { ok: true, events: [], count: 0 }
      case 'ore_log': return { ok: true, ores: [], count: 0 }
      case 'damage_log': return { ok: true, entries: [], count: 0 }
      case 'recipe_lookup': return { ok: true, query: args.query, recipes: [], count: 0 }
      case 'container_open': return { ok: true, open: true, screen: 'ChestScreen', slots: state.containerSlots || [], menu: { type: 'chest' } }
      case 'container_read': return { ok: true, open: true, screen: 'ChestScreen', slots: state.containerSlots || [], menu: { type: 'chest' } }
      case 'container_move': return { ok: true, moved: 1, verified: true, changed: [], mode: args.mode || 'quick' }
      case 'container_close': return { ok: true, open: false }
      case 'villager_trades': return { ok: true, trades: [], count: 0 }
      case 'trade_select': return { ok: true, index: args.index, times: args.times || 1, tradesExecuted: args.times || 1, beforeUses: 0, afterUses: args.times || 1, verified: true }
      case 'gui_describe': return { ok: true, class: 'TestScreen', screen: 'TestScreen', widgets: [], menu: null }
      case 'gui_click': return { ok: true, clicked: { index: args.index } }
      case 'gui_set': return { ok: true, index: args.index, value: args.value }
      case 'gui_click_at': return { ok: true, x: args.x, y: args.y }
      case 'gui_scroll': return { ok: true, x: args.x, y: args.y, delta: args.delta }
      case 'gui_close': return { ok: true, open: false }
      case 'create_probe': return { ok: true, blockEntity: null, item: null }
      case 'create_scroll': return { ok: true, value: args.value }
      case 'screenshot': return { ok: true, path: path.join(gameDir, 'screenshots', 'parity.png'), bytes: 3, width: 16, height: 16 }
      case 'screenshot_gui': return { ok: true, path: path.join(gameDir, 'screenshots', 'parity-gui.png'), bytes: 3 }
      case 'schematic_list': return { ok: true, files: [], count: 0 }
      case 'schematicannon_status': return { ok: true, state: 'IDLE', fuel: 0, progress: 0, anchor: null }
      case 'schematic_install': return { ok: true, installed: args.name }
      case 'save_world': return { ok: true, saved: true }
      case 'resync': return { ok: true, synced: true }
      case 'wake': return { ok: true, wasSleeping: false }
      case 'eat': return { ok: true, consumed: true, foodBefore: 20, foodAfter: 20, count: 2 }
      case 'use_item': return { ok: true, used: true, result: 'released' }
      case 'read_book': return { ok: true, title: 'Parity', author: 'test', pages: ['hello'] }
      case 'read_sign': return { ok: true, front: ['a', '', '', ''], back: ['', '', '', ''] }
      case 'item_info': return { ok: true, id: 'minecraft:stone', count: 12, components: {} }
      case 'auto_respawn': return { ok: true, enabled: true, deaths: 0, lastDeath: null }
      case 'combat_auto': return { ok: true, started: [], seen: 0, autoaim: true }
      case 'combat_status': return { ok: true }
      case 'set_pathing_policy': return { ok: true, break: !!args.break, place: !!args.place }
      case 'watch_damage': return { ok: true, amount: 0, source: 'none', health: 20 }
      case 'disconnect': return { ok: true, disconnected: true }
      case 'self_protect': return { ok: true, enabled: !!args.enabled }
      case 'new_tool_none': return { ok: true }
      default: return { ok: true, tool, args, echo: true }
    }
  }

  const server = http.createServer(async (req, res) => {
    const send = (code, obj) => {
      const body = JSON.stringify(obj)
      res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body) })
      res.end(body)
    }
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      if (req.method === 'GET' && url.pathname === '/health') return send(200, { ok: true })
      if (req.method === 'GET' && url.pathname === '/info') {
        const auth = String(req.headers.authorization || '')
        if (auth !== `Bearer ${token}`) return send(401, { ok: false, error: 'bad_token' })
        return send(200, info())
      }
      if (req.method === 'POST' && url.pathname === '/rpc') {
        const auth = String(req.headers.authorization || '')
        if (auth !== `Bearer ${token}`) return send(401, { ok: false, error: 'bad_token' })
        let body = ''
        for await (const chunk of req) body += chunk
        const parsed = body ? JSON.parse(body) : {}
        const result = rpc(String(parsed.tool || ''), parsed.args || {})
        return send(200, result)
      }
      if (url.pathname.startsWith('/jobs/')) {
        const parts = url.pathname.split('/').filter(Boolean)
        const id = decodeURIComponent(parts[1] || '')
        const job = jobs.get(id)
        if (!job) return send(404, { ok: false, error: 'unknown_job' })
        if (req.method === 'GET') return send(200, { ok: true, job })
        if (req.method === 'POST' && parts[2] === 'cancel') {
          job.state = 'cancelled'
          return send(200, { ok: true, job })
        }
      }
      return send(404, { ok: false, error: 'not_found' })
    } catch (e) {
      return send(500, { ok: false, error: String(e && e.message ? e.message : e) })
    }
  })

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port
      resolve({
        port,
        token,
        state,
        close: () => new Promise((r) => server.close(r)),
      })
    })
  })
}

/** Write a real registration file the CLI / legacy server can discover. */
export function writeInstance ({ stateDir, port, token, gameDir, heartbeatAt = Date.now(), protocol = 1, name = 'inst' }) {
  const dir = path.join(stateDir, 'instances')
  fs.mkdirSync(dir, { recursive: true })
  const body = {
    protocol,
    port,
    token,
    gameDir,
    loader: 'NeoForge',
    mcVersion: '1.21.1',
    bridgeVersion: '0.2.0-test',
    started: heartbeatAt - 10_000,
    heartbeatAt,
  }
  const file = path.join(dir, `${name}.json`)
  fs.writeFileSync(file, JSON.stringify(body, null, 2), 'utf8')
  return file
}

if (process.argv[1] && process.argv[1].endsWith('fake-bridge.mjs')) {
  const gameDir = process.argv[2] || process.cwd()
  const b = await startFakeBridge({ gameDir })
  console.log(JSON.stringify({ ok: true, port: b.port, token: '(hidden)' }))
}
