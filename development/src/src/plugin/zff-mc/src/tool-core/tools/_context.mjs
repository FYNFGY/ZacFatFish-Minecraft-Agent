/**
 * ZFF MC / tool-core/tools.mjs —— transport-independent 130-tool registry.
 *
 * This file holds the *only* implementation of the game tools. The legacy 旧 adapter
 * (旧 adapter), the zff-mc CLI and the DSH plugin all call registerTools()
 * with the same deps object, so a handler can never drift between transports.
 *
 * Schema construction is injected as `z`: the 旧 adapter passes real zod so the SDK can
 * publish zod-derived JSON Schema; the CLI/plugin pass JsonSchemaBuilder (schema.mjs) and
 * get the exact same JSON Schema without a zod dependency.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { sanitizeChatText } from '../lib/chat-sanitize.mjs';
import { readModStore } from '../lib/store.mjs';
import { sanitizeInstance, codeOf } from '../bridge-client.mjs';
import { synthesize as synthesizeReachability } from '../lib/reachability.mjs';
import { searchBlueprints, downloadBlueprint } from '../lib/schematics.mjs';
import { readSchematic } from '../lib/nbt-lite.mjs';
import { canRunCommand, canFetchUrl, safeFilename } from '../lib/policy.mjs';

export function createContext (deps) {

  const { store, hub, cr, interrupts, emergency, usage, inventory, workspace, z, sleep, mirrorEnv } = deps;
  const state = { lastCompact: null };
  const inventoryCounts = (inv) => {
    const m = new Map();
    for (const it of (inv?.items || [])) m.set(it.id, (m.get(it.id) || 0) + it.count);
    return m;
  };
  const deltaOf = (prev, cur) => {
    if (!prev) return null;
    const d = {};
    for (const k of ['health', 'food', 'air', 'xpLevel', 'blockLight', 'fluidAtFeet']) {
      if (prev[k] !== cur[k]) d[k] = { from: prev[k], to: cur[k] };
    }
    if (prev.usedSlots !== cur.usedSlots) d.usedSlots = { from: prev.usedSlots, to: cur.usedSlots };
    const changes = [];
    const ids = new Set([...prev.counts.keys(), ...cur.counts.keys()]);
    for (const id of ids) {
      const before = prev.counts.get(id) || 0;
      const after = cur.counts.get(id) || 0;
      if (before !== after) changes.push({ id, delta: after - before, now: after });
    }
    if (changes.length) d.inventory = changes;
    return Object.keys(d).length ? d : null;
  };

  /**
   * Polls a job until it reaches a terminal state (or the deadline). Used by tools that post-process.
   * Ph7 M1-3: every 250 ms it also checks the interrupt engine; a hit cancels **this** job only and
   * returns immediately, so a `collect_drops` call no longer sits out its full 60 s timeout.
   */
  const waitJob = async (jobId, seconds, store, tool = 'wait_job') => {
    const deadline = Date.now() + Math.max(5, Math.min(600, seconds)) * 1000;
    let last = null;
    while (Date.now() < deadline) {
      const hit = interrupts.peek(tool);
      if (hit) {
        let cancelled = false;
        try { await store.cancel(jobId); cancelled = true; } catch { /* the job may already be gone */ }
        return {
          ok: false,
          error: 'interrupted',
          interrupt: hit,
          jobId,
          cancelled,
        };
      }
      try {
        last = await store.job(jobId);
      } catch (e) {
        return last || { jobId, state: 'unknown', error: e.message };
      }
      if (last && ['done', 'failed', 'cancelled'].includes(last.state)) return last;
      await new Promise((r) => setTimeout(r, 250));
    }
    return last || { jobId, state: 'timeout' };
  };
  const t = z.number().int().min(1).max(600).optional();
  const coord = z.number().int();
  const optCoord = z.number().int().optional();

  // Ph8: server-side terrain helpers. They use the existing block_query RPC (max 64 per call)
  // instead of adding another mod-side scanner; this keeps the vanilla+bridge surface small.
  async function queryBlocks (positions, timeoutSeconds = 5) {
    const out = [];
    for (let i = 0; i < positions.length; i += 64) {
      const chunk = positions.slice(i, i + 64);
      const r = await store.rpc('block_query', { positions: chunk }, timeoutSeconds);
      if (Array.isArray(r?.blocks)) out.push(...r.blocks);
    }
    return out;
  }

  function blockFlags (b) {
    const air = b?.air === true;
    const loaded = b?.loaded !== false;
    const collision = Array.isArray(b?.collision) ? b.collision : [];
    const full = collision.some((a) => Array.isArray(a) && a.length >= 6
      && Number(a[0]) === 0 && Number(a[1]) === 0 && Number(a[2]) === 0
      && Number(a[3]) === 1 && Number(a[4]) === 1 && Number(a[5]) === 1);
    return {
      id: String(b?.id ?? (loaded ? 'minecraft:air' : 'minecraft:unloaded')),
      air,
      full,
      nonFull: !air && !full,
      loaded,
    };
  }

  async function playerBlock () {
    const st = await store.rpc('get_state', {}, 5);
    const p = st?.player;
    if (!p) throw new Error('no player');
    return { x: Math.floor(Number(p.x)), y: Math.floor(Number(p.y)), z: Math.floor(Number(p.z)) };
  }

  async function layerSnapshot (y) {
    const p = await playerBlock();
    const positions = [];
    for (let dz = -7; dz <= 7; dz++) {
      for (let dx = -7; dx <= 7; dx++) positions.push([p.x + dx, y, p.z + dz]);
    }
    const blocks = await queryBlocks(positions, 5);
    const by = new Map(blocks.map((b) => [`${b.pos?.[0]},${b.pos?.[1]},${b.pos?.[2]}`, b]));
    const ids = [];
    const air = [];
    const nonFull = [];
    const unloaded = [];
    for (let dz = -7; dz <= 7; dz++) {
      const idRow = [];
      const airRow = [];
      const nfRow = [];
      for (let dx = -7; dx <= 7; dx++) {
        const b = by.get(`${p.x + dx},${y},${p.z + dz}`);
        const f = blockFlags(b || {});
        idRow.push(f.id);
        airRow.push(f.air);
        nfRow.push(f.nonFull);
        if (!f.loaded) unloaded.push([p.x + dx, y, p.z + dz]);
      }
      ids.push(idRow);
      air.push(airRow);
      nonFull.push(nfRow);
    }
    return {
      ok: true,
      y,
      center: [p.x, y, p.z],
      origin: [p.x - 7, p.z - 7],
      rows: 15,
      cols: 15,
      ids,
      air,
      nonFull,
      unloaded,
    };
  }

  /**
   * Enriched env_read: the normal tick-sampled environment plus nearby blocks, surface, foot layer,
   * player state and inventory. Used by env_read and automatically after wait_events.
   */
  async function readEnvEnriched (timeoutSeconds = 3) {
    const t = Math.max(1, Math.min(10, Number(timeoutSeconds) || 3));
    const env = await store.rpc('env_read', {}, t);
    let p = null;
    try { p = await playerBlock(); } catch { /* keep env even without a player */ }
    const center = p ? [p.x, p.y, p.z] : undefined;
    const jobs = [
      store.rpc('get_state', { compact: true }, 3),
      store.rpc('inventory_slots', {}, 3),
      p ? store.rpc('scan_area', {
        center, radius: 5, shape: 'cube', includeAir: false,
        includeEntities: true, maxBlocks: 120, timeoutSeconds: 3,
      }, 5) : Promise.resolve(null),
      p ? store.rpc('scan_surface', {
        center, radius: 6, mode: 'connected', includeNonFull: true,
        includeEntities: true, maxSurface: 120, timeBudgetMs: 500, timeoutSeconds: 4,
      }, 6) : Promise.resolve(null),
      p ? layerSnapshot(p.y) : Promise.resolve(null),
    ];
    const [stateR, invR, areaR, surfaceR, layerR] = await Promise.allSettled(jobs);
    const out = { ...(env && typeof env === 'object' ? env : { ok: false, error: 'env_unavailable' }) };
    // Put the high-value structured fields before the larger block scans so the 30 KB cap cannot
    // truncate player/inventory/foot information first.
    if (stateR.status === 'fulfilled' && stateR.value?.player) out.playerState = stateR.value.player;
    if (invR.status === 'fulfilled' && invR.value) {
      const inv = invR.value;
      out.inventoryDetail = {
        ok: inv.ok,
        selectedSlot: inv.selectedSlot,
        slots: Array.isArray(inv.slots) ? inv.slots.filter((s) => s && s.id && s.id !== 'minecraft:air') : [],
      };
    }
    if (layerR.status === 'fulfilled' && layerR.value) out.layerFoot = layerR.value;
    if (areaR.status === 'fulfilled' && areaR.value) out.areaScan = areaR.value;
    if (surfaceR.status === 'fulfilled' && surfaceR.value) out.surfaceScan = surfaceR.value;
    const errors = [];
    for (const [name, r] of [['playerState', stateR], ['inventory', invR], ['areaScan', areaR], ['surfaceScan', surfaceR], ['layerFoot', layerR]]) {
      if (r.status === 'rejected') errors.push({ field: name, error: String(r.reason?.message || r.reason) });
    }
    if (errors.length) out.scanErrors = errors;
    return out;
  }

  async function reachabilitySnapshot () {
    const p = await playerBlock();
    const positions = [];
    for (let dy = -2; dy <= 3; dy++) {
      for (let dz = -7; dz <= 7; dz++) {
        for (let dx = -7; dx <= 7; dx++) positions.push([p.x + dx, p.y + dy, p.z + dz]);
      }
    }
    const blocks = await queryBlocks(positions, 5);
    const map = new Map(blocks.map((b) => [`${b.pos?.[0]},${b.pos?.[1]},${b.pos?.[2]}`, blockFlags(b)]));
    const blockAt = (x, y, z) => map.get(`${x},${y},${z}`) || {
      id: 'minecraft:unloaded', air: false, full: true, nonFull: false, loaded: false,
    };
    return synthesizeReachability({ px: p.x, pz: p.z, feetY: p.y, blockAt });
  }

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    ;

                                                                                                                                                                                                                                                                                                                                                                                                               ;

                                                                                                                                                                                                                   ;

                                                                                                                                                                  ;

                                                                                                                                                                                                                                                                                                           ;
                                                                                                                                          ;
                                                                                                                                                                                                                                                                                                                                                       ;
                                                                                                                                                                                                                                        ;
                                                                                                                                                                                                                                                                                                                                                                                                  ;
                                                                                                                                                                     ;
                                                                                                                                                                                                                                                       ;
                                                                                                                                                                                                                                                                                                                                                                                                    ;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                    ;

                                                                                                                                                                                                                                                                                                                  ;

                                                                                                                                                                                                                                                                                                                                                                                                                      ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              ;

                                                                                                                                                                                                                                                                                                                                                                    ;

                                                                                                                                                                                                                                                                                                                             ;

                                                                                                                                                                                                                                                                              ;

                                                                                                                                                                                                              ;

                                                                                                                                               ;

                                                                                                                                                                                                                                                         ;

                                                                                                                                                                                                                                                                                                                                    ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              ;

  // Ph6 §2.8.4: a long block is sliced into 2 s calls so the flag can be checked *between* slices.
  // Hitting the flag returns the neutral error and does NOT cancel the underlying job: the events are
  // still there when the agent comes back, and the player's message must not cost the agent its work.
                                                                                                                                                                                                                                                                                                                                                                                                                                                 ;

                                                                                                                                                     ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             ;

                                                                                                                                                                                                                                                                                                   ;

                                                                                                                                             ;

                                                                                                                                                                                    ;

                                                                                                                                                         ;

                                                                                                                                                                                                                                                                                                                                                                          ;

  // M1: the full loaded-entity view. Kept separate from `entity_query` so the old tool's
  // payload stays untouched; `query` is the documented short alias.
  const queryEntities = async (a) => {
    const radius = Math.max(1, Math.min(128, Math.trunc(Number(a.radius) || 16)));
    const limit = Math.max(1, Math.min(200, Math.trunc(Number(a.limit) || 200)));
    const raw = await store.rpc('entity_query', { radius, limit: 200 }, a.timeoutSeconds || 5);
    let entities = Array.isArray(raw?.entities) ? raw.entities : [];
    const types = Array.isArray(a.types) ? a.types.map((x) => String(x).toLowerCase()).filter(Boolean) : [];
    if (types.length) {
      entities = entities.filter((e) => {
        const t = String(e?.type || '').toLowerCase();
        return types.some((want) => t === want || t.includes(want));
      });
    }
    // The Bridge scans a cube; enforce the distance semantics promised by the tool.
    entities = entities.filter((e) => {
      const d = Number(e?.distance);
      return !Number.isFinite(d) || d <= radius;
    });
    const sorted = entities.slice().sort((x, y) => Number(x.distance || 0) - Number(y.distance || 0));
    const total = sorted.length;
    const truncated = raw?.truncated === true || sorted.length > limit;
    const out = sorted.slice(0, limit).map((e) => ({
      ...e,
      pos: [e.x, e.y, e.z],
      vehicle: e.vehicle ?? null,
      passengers: Array.isArray(e.passengers) ? e.passengers : [],
    }));
    if (a.includeSelf === true) {
      try {
        const st = await store.rpc('get_state', { compact: true }, 3);
        const p = st?.player;
        if (p && !out.some((e) => e.player === true)) {
          out.unshift({
            id: 'self', uuid: null, type: 'minecraft:player', name: p.name || null,
            x: p.x, y: p.y, z: p.z, pos: [p.x, p.y, p.z], distance: 0,
            health: p.health, maxHealth: p.maxHealth, player: true,
            vehicle: null, passengers: [],
          });
        }
      } catch { /* self is optional */ }
    }
    let center = Array.isArray(raw?.center) ? raw.center : null;
    if (!center) {
      try {
        const st = await store.rpc('get_state', { compact: true }, 3);
        const p = st?.player;
        if (p) center = [p.blockX, p.blockY, p.blockZ];
      } catch { /* leave null */ }
    }
    return {
      ok: true,
      center,
      radius,
      entities: out,
      total: a.includeSelf === true && out.some((e) => e.id === 'self') ? Math.max(total, out.length) : total,
      returned: out.length,
      truncated,
      scanMode: raw?.scanMode ?? null,
    };
  };
                                                                                                                                                                                                                                                                                                                                                                                                              ;
                                                                                                                                                                                                                                                                                                               ;

  // M2: Xaero is optional. `map_status` is an internal Bridge RPC used for the availability
  // preflight; `query_xaero_map` is the public tool.
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 ;

                                                                                                                                                                                                                                                                                   ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              ;

                                                                                                                                                                                          ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              ;

                                                                                                                                                                                                                                                                                                                                     ;

                                                                                                                                                                                                                                                                                                                                                                                                                      ;

                                                                                                                                                                                                                                                                           ;

                                                                                                                                                                                                                                                                                                          ;

  // Ph9: when a path job fails, include the current foot layer so the agent can see why.
  const PATH_FAILURE_TOOLS = new Set(['path_to', 'path_open', 'path_open_ex', 'walk_to', 'walk']);
  async function enrichPathFailure(job) {
    if (!job || job.state !== 'failed' || !PATH_FAILURE_TOOLS.has(job.tool)) return job;
    try {
      const p = await playerBlock();
      job.layerFoot = await layerSnapshot(p.y);
    } catch (e) {
      job.layerFoot = { ok: false, error: String(e?.message || e) };
    }
    return job;
  }

                                                                                                                                                                                                                            ;

                                                                                                                                       ;

                                                                                                                                                                                                                                                                                                                                                          ;

                                                                                                                                                                                                                                                                                                                                                               ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           ;

                                                                                                                                                                                                                                                                                                                                                              ;

                                                                                                                                                                                                                                                                                                                                                                                                                               ;

                                                                                                                                            ;

                                                                                                                                                                                                                                                                                                                                                                                     ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  ;

  /**
   * M1: targeted pickup. Preflight is synchronous and MUST happen before any movement/job:
   *   1. can the inventory accept this item at all?
   *   2. is there at least one item entity with this exact id in range?
   * Only when both pass do we create the Bridge `collect_item` job.
   */
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        ;

                                                                                                                                                                                                                                                                                                                                                                                                                                        ;

                                                                                                                                                                                                                                                                                                 ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          ;

                                                                                                                                                                                                                                            ;

                                                                                                                                                                                          ;

                                                                                                                                                                                                                                                                                                                         ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        ;

                                                                                                                                                                                                                                                                             ;

                                                                                                                                                                                                                                                                                                                     ;

                                                                                                                                                                                         ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        ;

                                                                                                                                                                                                                                                                        ;

                                                                                                                                          ;
                                                                                                                                                                                                                             ;
                                                                                                                                                                                   ;
                                                                                                                                                                        ;
                                                                                                                                                                                                                                                                           ;

                                                                                                                                                                                                                          ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              ;

                                                                                                                                         ;

                                                                                                                                                                         ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               ;

                                                                                                                                                                                                                                                                   ;

  // 2026-11-04 Ph8: wait_events is allowed again, but a hard cap of 10 s prevents the agent
  // from standing still for minutes. The mod's own max is 120 s; the server clamps before RPC.
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              ;

  // 2026-11-02: the only explicit pull tool. Every tool response already carries infoTxt;
  // this exists so the CR can pull without starting/stopping anything.
                                                                                                     ;

                                                                                                                                                                                                                                              ;

                                                                                                                                                                                                                                                                                  ;

                                                                                                                     ;

  // Session memory is owned by the DSH plugin (src/loop/session-memory.mjs); the game client
  // no longer stores AI memory. TodoList remains server-side game state.
                                                                                                                                                   ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   ;

                                                                                                                                          ;

                                                                                                                                                           ;

                                                                                                                                                                                                                                                                                                                                                                ;

                                                                                               ;

                                                                                                                                                             ;

                                                                                                                                                                                                                                                                              ;

                                                                                                                                                                                      ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 ;

                                                                                                                                                                                                                                                                                                                                                                                                      ;

                                                                                                                                               ;

  // ------------------------------------------------------------------ Ph6 M1 primitives (§4)
  //
  // chat_turn / env_read / store_* are the only three things CR needs to live in the game. They are
  // deliberately small: the queue, the cursor and the flag all live here, in Node, never in the mod.

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           ;

                                                                                                                                                                             ;

                                                                                                                                                                                           ;

                                                                                                                                                                                                                  ;

                                                                                                                                                                                                                                                            ;

                                                                                                                                                                                                     ;

                                                                                                                                                                                                                                         ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         ;

  function snbtString (v) {
    return `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]/g, ' ')}"`;
  }

  async function installedSchematic (name) {
    const wanted = String(name || '').trim();
    if (!wanted) throw new Error('schematic name is required');
    const list = await store.rpc('schematic_list', { limit: 500 }, 5);
    const files = Array.isArray(list?.files) ? list.files : [];
    const base = path.basename(wanted);
    const f = files.find((x) => x.name === base) || files.find((x) => x.name.toLowerCase() === base.toLowerCase());
    if (!f) throw new Error(`schematic_not_installed: ${base}`);
    return f;
  }

  async function loadSchematicMeta (name) {
    const f = await installedSchematic(name);
    let meta = null;
    let metaError = null;
    try { meta = readSchematic(f.path); } catch (e) { metaError = String(e?.message || e); }
    if (!meta?.size || meta.size.length !== 3) {
      throw new Error(`schematic_metadata_missing: ${metaError || 'size'}`);
    }
    return { file: f, meta };
  }

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            ;

                                                                                                                                                                                                                                                 ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                            ;

                                                                                                                                                                                                                                     ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   ;

                                                                                                                                                                                                                                ;

                                                                                                                                                                                                                                                ;

                                                                                                                             ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              ;

                                                                                                                                                                                                                                                                                                                                                                                            ;

                                                                                                                                                                                  ;

                                                                                                                                                                                                       ;

                                                                                                                                                    ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          ;

  // ------------------------------------------------------------------ Ph6 ISSUE batch (§5)
  //
  // These tools fix problems found in real play (docs/ph6/ISSUE.md). They live in the mod's
  // `IssueTools` class; `Tools.call` delegates there from its default branch, so nothing above needs to
  // change. Descriptions say what is *not* guaranteed (client-side prediction vs server confirmation).

                                                                                                                                               ;

  const normalizeUse = (r) => {
    // The mod used to report `consumed_early` when the client had to restart its using state; the food
    // WAS consumed, so present it as a normal success (and keep the diagnostic flag).
    if (r && r.consumed === true && r.result === 'consumed_early') {
      return { ...r, consumedEarly: true, result: 'consumed' };
    }
    return r;
  };
                                                                                                                                                                                                                                                                                                                                                             ;

                                                                                                                                                                                                                                                                                                                                                      ;

                                                                                                                                                                                                                                               ;

                                                                                                                                                                                                     ;

                                                                                                                                                                                                                            ;

                                                                                                                                         ;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           ;

                                                                                                                                                                                                                                                                                                                      ;
  return {
    store, hub, cr, interrupts, emergency, usage, inventory, workspace, z, sleep, mirrorEnv, deps, inventoryCounts, deltaOf, waitJob, t, coord, optCoord, queryBlocks, blockFlags, playerBlock, layerSnapshot, readEnvEnriched, reachabilitySnapshot, queryEntities, PATH_FAILURE_TOOLS, enrichPathFailure, snbtString, installedSchematic, loadSchematicMeta, normalizeUse, fsp, path, sanitizeChatText, readModStore, sanitizeInstance, codeOf, synthesizeReachability, searchBlueprints, downloadBlueprint, readSchematic, canRunCommand, canFetchUrl, safeFilename,
    state,
  }
}
