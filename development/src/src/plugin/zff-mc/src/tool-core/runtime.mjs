/**
 * ZFF MC / tool-core/runtime.mjs —— one long-lived tool runtime over one bridge workspace.
 *
 * Created by:
 *   · the 旧 adapter (旧 adapter, stdio only after M0)
 *   · the zff-mc CLI (one runtime per process, discarded after the command)
 *   · the DSH plugin (one runtime for the whole DSH session; keeps ChatHub/Emergency in memory)
 *
 * The runtime owns the same service objects the old 旧后台 created:
 *   MemoryStore / ChatHub / CrStore / InterruptManager / EmergencyState / ToolUsage / env mirror.
 * Adapters only format results; they never reimplement a tool.
 */
import fsp from 'node:fs/promises'
import path from 'node:path'

import { BridgeClient, codeOf } from './bridge-client.mjs'
import { createRegistry } from './registry.mjs'
import { registerTools, TOOL_COUNT } from './tools.mjs'
import { buildManifest, resolveToolName } from './manifest.mjs'
import { versionCheck } from './version.mjs'
import { budgetResult } from './lib/result-budget.mjs'
import { JsonSchemaBuilder, shapeToJsonSchema } from './schema.mjs'
import { InventoryService } from './inventory.mjs'
import { AgentStore } from './agent-store.mjs'
import { JobManager } from './lib/job-manager.mjs'
import { ChatHub } from './lib/chat-hub.mjs'
import { CrStore } from './lib/store.mjs'
import { InterruptManager } from './lib/interrupts.mjs'
import { EmergencyState } from './lib/emergency.mjs'
import { ToolUsage } from './lib/tool-usage.mjs'

export const RUNTIME_VERSION = '0.2.0-m2'
const ENV_MIRROR_MS = 500
const MAX_TOOL_TEXT = 30_000

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export function capText (text) {
  if (Buffer.byteLength(text, 'utf8') <= MAX_TOOL_TEXT) return text
  return text.slice(0, MAX_TOOL_TEXT - 200) + '\n... [truncated by zff-mc at 30 KB]'
}

/** Old 旧后台 error body, kept byte-for-byte for parity. */
export function errorBody (e) {
  const body = { ok: false, error: codeOf(e), message: e && e.message ? e.message : String(e) }
  if (e && e.partial) body.partial = true
  return body
}

/** The text payload of a binary (__bridgeContent) tool result. */
export function textOfBinary (value) {
  const first = Array.isArray(value?.content) ? value.content.find((c) => c?.type === 'text') : null
  if (!first) return null
  try { return JSON.parse(first.text) } catch { return { ok: true, text: first.text } }
}

/**
 * @param {{
 *   workspace?: string, stateDir?: string, instanceFile?: string, tokenFile?: string,
 *   bridge?: any, z?: any, log?: (m:string)=>void,
 * }} opts
 */
export function createToolRuntime (opts = {}) {
  const workspace = path.resolve(opts.workspace || process.env.MC_WORKSPACE || process.cwd())
  const log = opts.log || ((m) => { try { process.stderr.write(String(m) + '\n') } catch { /* ignore */ } })
  const z = opts.z || JsonSchemaBuilder
  const store = opts.bridge || new BridgeClient({
    stateDir: opts.stateDir,
    instanceFile: opts.instanceFile,
    tokenFile: opts.tokenFile,
    workspace,
  })
  const hub = new ChatHub({ workspace, log })
  const cr = new CrStore(workspace)
  const agentStore = new AgentStore(workspace, { cr })
  const jobs = new JobManager(store)
  const interrupts = new InterruptManager({
    workspace,
    log,
    onFall: async (evt) => {
      try { await store.cancelActiveJobs('fall') } catch { /* best effort */ }
      try { await store.rpc('stop_all', { reason: `fall: ${evt.detail}` }, 5) } catch { /* best effort */ }
    },
  })
  const emergency = new EmergencyState({ log })
  const usage = new ToolUsage({ file: path.join(workspace, 'runtime', 'tool-usage.json'), log })
  const inventory = new InventoryService({ store, emergency, log })
  const registry = createRegistry()
  // The CLI is one process per command; the plugin is long-lived. Persisting the chat queue is
  // therefore opt-in: it lets consecutive `zff-mc tool call chat_turn` calls behave like one
  // session, while the 旧后台 adapter keeps the old "unread is memory only" semantics.
  const persistChat = opts.persistChat === true
  const persistJobs = opts.persistChat === true || opts.persistJobs === true
  const chatStateFile = path.join(workspace, 'runtime', 'zff-chat-state.json')
  const chatSeenFile = path.join(workspace, 'runtime', 'zff-chat-seen.json')
  const jobsStateFile = path.join(workspace, 'runtime', 'zff-active-jobs.json')
  const emergencyStateFile = path.join(workspace, 'runtime', 'zff-emergency-state.json')

  let lastEnvMirrorAt = 0
  const mirrorEnv = async (env) => {
    const now = Date.now()
    if (now - lastEnvMirrorAt < ENV_MIRROR_MS) return
    lastEnvMirrorAt = now
    try {
      const dir = path.join(workspace, 'runtime')
      await fsp.mkdir(dir, { recursive: true })
      const body = { ...env, mirroredAt: now }
      const tmp = path.join(dir, 'env-inbox.json.tmp')
      await fsp.writeFile(tmp, JSON.stringify(body, null, 2), 'utf8')
      await fsp.rename(tmp, path.join(dir, 'env-inbox.json'))
    } catch { /* mirroring is best effort */ }
  }

  registerTools(registry, {
    store, hub, cr, interrupts, emergency, usage, inventory, workspace, z, sleep, mirrorEnv,
  })
  if (registry.size() !== TOOL_COUNT) {
    throw new Error(`tool registry has ${registry.size()} tools, expected ${TOOL_COUNT}`)
  }

  const toolList = registry.list().map((t) => ({
    name: t.name,
    description: t.description,
    schema: shapeToJsonSchema(t.schema),
    // Transport-specific raw shape: real zod for the 旧后台 adapter, JsonSchema nodes for CLI.
    rawSchema: t.schema,
  }))

  /**
   * Persist the in-memory chat queue for the CLI's one-process-per-call model.
   * This is deliberately CLI-only (persistChat=true); the 旧后台 adapter keeps the historical
   * "unread queue is memory only" behaviour.
   */
  async function loadChatState () {
    if (!persistChat) return
    try {
      const raw = JSON.parse(await fsp.readFile(chatStateFile, 'utf8'))
      if (Array.isArray(raw.unread)) hub.unread = new Map(raw.unread.map((m) => [m.seq, m]))
      if (Array.isArray(raw.inflight)) hub.inflight = new Map(raw.inflight.map((m) => [m.seq, m]))
      if (Array.isArray(raw.self)) hub.self = raw.self
      if (Number.isInteger(raw.selfSeq)) hub.selfSeq = raw.selfSeq
      if (Number.isInteger(raw.cursor)) hub.cursor = raw.cursor
      if (Number.isInteger(raw.lastAck)) hub.lastAck = raw.lastAck
      if (typeof raw.flagUserChat === 'boolean') hub.flagUserChat = raw.flagUserChat
      if (Number.isFinite(raw.flagSetAt)) hub.flagSetAt = raw.flagSetAt
      if (typeof raw.flagReason === 'string') hub.flagReason = raw.flagReason
      if (Number.isFinite(raw.flaggedCount)) hub.flaggedCount = raw.flaggedCount
      hub.publishFlag()
    } catch { /* first run / corrupt state: start empty */ }
    try {
      const seen = JSON.parse(await fsp.readFile(chatSeenFile, 'utf8'))
      if (Array.isArray(seen)) chatSeen = new Set(seen)
    } catch { /* first run */ }
  }

  async function loadJobsState () {
    if (!persistJobs) return
    try {
      const raw = JSON.parse(await fsp.readFile(jobsStateFile, 'utf8'))
      if (store && store.activeJobs instanceof Map && Array.isArray(raw.jobs)) {
        for (const j of raw.jobs) {
          if (j && typeof j.id === 'string') store.activeJobs.set(j.id, { tool: String(j.tool || '?'), at: Number(j.at) || Date.now() })
        }
      }
    } catch { /* first run */ }
  }

  /** CLI one-shot: keep the full-bag alert across calls so `env_read.alerts` can see it. */
  async function loadEmergencyState () {
    if (!persistChat) return
    try {
      const raw = JSON.parse(await fsp.readFile(emergencyStateFile, 'utf8'))
      if (Array.isArray(raw.inventoryLines)) emergency.inventoryLines = raw.inventoryLines.slice(-20)
      if (raw.inventoryFullAlert && typeof raw.inventoryFullAlert === 'object') emergency.inventoryFullAlert = raw.inventoryFullAlert
      if (typeof raw.mapKey === 'string') emergency.mapKey = raw.mapKey
    } catch { /* first run */ }
  }

  async function saveEmergencyState () {
    if (!persistChat) return
    try {
      const dir = path.join(workspace, 'runtime')
      await fsp.mkdir(dir, { recursive: true })
      const body = {
        inventoryLines: emergency.inventoryLines.slice(-20),
        inventoryFullAlert: emergency.inventoryFullAlert,
        mapKey: emergency.mapKey,
        updatedAt: Date.now(),
      }
      const tmp = emergencyStateFile + '.tmp'
      await fsp.writeFile(tmp, JSON.stringify(body, null, 2), 'utf8')
      await fsp.rename(tmp, emergencyStateFile)
    } catch { /* best effort */ }
  }

  async function saveJobsState () {
    if (!persistJobs) return
    try {
      if (!(store && store.activeJobs instanceof Map)) return
      const dir = path.join(workspace, 'runtime')
      await fsp.mkdir(dir, { recursive: true })
      const jobs = [...store.activeJobs.entries()].slice(-500).map(([id, meta]) => ({ id, tool: meta.tool, at: meta.at }))
      const tmp = jobsStateFile + '.tmp'
      await fsp.writeFile(tmp, JSON.stringify({ version: 1, jobs }, null, 2), 'utf8')
      await fsp.rename(tmp, jobsStateFile)
    } catch { /* best effort */ }
  }

  async function saveChatState () {
    if (!persistChat) return
    try {
      const dir = path.join(workspace, 'runtime')
      await fsp.mkdir(dir, { recursive: true })
      const body = {
        unread: [...hub.unread.values()],
        inflight: [...hub.inflight.values()],
        self: hub.self,
        selfSeq: hub.selfSeq,
        cursor: hub.cursor,
        lastAck: hub.lastAck,
        flagUserChat: hub.flagUserChat,
        flagSetAt: hub.flagSetAt,
        flagReason: hub.flagReason,
        flaggedCount: hub.flaggedCount,
        updatedAt: Date.now(),
      }
      const tmp = chatStateFile + '.tmp'
      await fsp.writeFile(tmp, JSON.stringify(body, null, 2), 'utf8')
      await fsp.rename(tmp, chatStateFile)
    } catch { /* state persistence is best effort */ }
    try {
      if (chatSeen) {
        const tmp = chatSeenFile + '.tmp'
        await fsp.writeFile(tmp, JSON.stringify([...chatSeen].slice(-500), null, 2), 'utf8')
        await fsp.rename(tmp, chatSeenFile)
      }
    } catch { /* best effort */ }
  }

  async function persistState () {
    await saveChatState()
    await saveJobsState()
    await saveEmergencyState()
  }

  /**
   * Execute one tool with the exact wrapper the old 旧后台 used:
   * usage count -> interrupt begin -> handler -> InfoTxt pull -> merge cleared/interrupt.
   *
   * @returns {Promise<{ok:boolean, value?:any, error?:object, infoTxt:string[],
   *                   cleared:any[], interrupt:any, ms:number}>}
   */
  async function invoke (name, args = {}, extra = {}) {
    const t0 = Date.now()
    const internal = extra.internal === true || args?.__internal === true
    if (args && args.__internal !== undefined) {
      args = { ...args }
      delete args.__internal
    }
    const entry = registry.get(name)
    if (!entry) {
      return { ok: false, error: { ok: false, error: 'unknown_tool', message: `unknown tool: ${name}` }, infoTxt: [], cleared: [], interrupt: null, ms: 0 }
    }
    const bridgeVersion = store?.active?.bridgeVersion || store?.bridgeVersion
    if (bridgeVersion) {
      const vc = versionCheck({ bridgeVersion })
      if (!vc.ok) {
        return { ok: false, error: { ok: false, error: vc.error, message: vc.message, version: vc }, infoTxt: [], cleared: [], interrupt: null, ms: 0 }
      }
    }
    if (!internal) usage.record(name)
    const begin = interrupts.beginCall(name)
    if (begin.interrupt && (name === 'job_status' || name === 'path_status') && args && args.jobId) {
      let jobTool = null
      try {
        const j = await store.job(args.jobId)
        jobTool = j && j.tool ? String(j.tool) : null
      } catch { /* unknown */ }
      const protectedJob = jobTool && interrupts.isNeverInterrupt(begin.interrupt.type, jobTool)
      if (!protectedJob) {
        let cancelled = false
        try { await store.cancel(args.jobId); cancelled = true } catch { /* job already gone */ }
        await persistState()
        return {
          ok: true,
          value: {
            ok: false,
            error: 'interrupted',
            interrupt: begin.interrupt,
            jobId: args.jobId,
            cancelled,
            cleared: begin.cleared,
          },
          infoTxt: emergency.buildAndClear(),
          cleared: begin.cleared,
          interrupt: begin.interrupt,
          ms: Date.now() - t0,
        }
      }
    }
    let value
    try {
      value = await entry.handler(args || {}, extra || {})
    } catch (e) {
      const infoTxt = emergency.buildAndClear()
      await persistState()
      return { ok: false, error: errorBody(e), infoTxt, cleared: begin.cleared, interrupt: begin.interrupt, ms: Date.now() - t0 }
    }
    const infoTxt = emergency.buildAndClear()
    let wrapped = value
    if (value && typeof value === 'object' && !Array.isArray(value) && !value.__bridgeContent) {
      wrapped = { ...value, infoTxt }
      if (begin.cleared.length) wrapped.cleared = begin.cleared
      if (begin.interrupt && wrapped.interrupt == null) wrapped.interrupt = begin.interrupt
    } else if (value && typeof value === 'object' && value.__bridgeContent) {
      wrapped = value
      if (infoTxt.length) {
        wrapped = { ...value, content: [...(value.content || []), { type: 'text', text: JSON.stringify({ infoTxt }) }] }
      }
    } else if (infoTxt.length) {
      wrapped = { ok: true, result: value, infoTxt }
    }
    if (wrapped && typeof wrapped === 'object' && !wrapped.__bridgeContent) wrapped = budgetResult(wrapped)
    await persistState()
    return { ok: true, value: wrapped, infoTxt, cleared: begin.cleared, interrupt: begin.interrupt, ms: Date.now() - t0 }
  }

  /** Read recent chat directly from the bridge (normalized, read-only). */
  async function readChatHistory (limit = 80) {
    const raw = await store.rpc('chat_history', { limit }, 5)
    return normalizeChatMessages(raw)
  }

  /** Feed one bridge env/jobs snapshot into EmergencyState + the env mirror. */
  async function pollOnce () {
    try {
      const env = await store.rpc('env_read', {}, 3)
      emergency.updateEnv(env)
      await mirrorEnv(env)
    } catch { /* no client / paused */ }
    try {
      const jl = await store.rpc('jobs_list', {}, 3)
      emergency.updateJobs(jl && Array.isArray(jl.jobs) ? jl.jobs : [])
    } catch { /* no client */ }
  }

  /**
   * Chat polling replaces the old 57611 daemon push: the mod's chat_history is read-only and
   * the first snapshot is treated as "already seen" so a restart never replays old lines.
   */
  let chatSeen = null
  let lastChatPollAt = 0
  async function pollChat (force = false) {
    const now = Date.now()
    if (!force && now - lastChatPollAt < 1000) return { ok: false, reason: 'throttled' }
    lastChatPollAt = now
    let messages
    try {
      messages = await readChatHistory(80)
    } catch (e) {
      return { ok: false, reason: codeOf(e) }
    }
    const key = (m) => `${Number(m.time) || 0}|${m.sender || ''}|${m.text || ''}|${m.outgoing ? 1 : 0}`
    if (!chatSeen) {
      chatSeen = new Set(messages.map(key))
      return { ok: true, seeded: true, messages: messages.length }
    }
    let accepted = 0
    let flagged = false
    const fresh = []
    for (const m of messages) {
      const k = key(m)
      if (chatSeen.has(k)) continue
      chatSeen.add(k)
      fresh.push(m)
    }
    if (fresh.length) {
      const r = hub.ingest(fresh.map((m) => ({
        type: m.type || 'chat',
        text: m.text || '',
        sender: m.sender ?? null,
        self: m.outgoing === true,
        time: m.time || now,
      })))
      accepted = r.accepted
      flagged = r.flagged
      if (flagged) emergency.setUserChat(fresh.filter((m) => m.type === 'chat' && m.outgoing !== true).length || 1)
    }
    // Keep the seen set bounded.
    if (chatSeen.size > 500) chatSeen = new Set([...chatSeen].slice(-300))
    await saveChatState()
    return { ok: true, fresh: fresh.length, accepted, flagged }
  }

  let pollerTimer = null
  let pollerBusy = false
  let chatBusy = false
  function startPoller (intervalMs = 500) {
    if (pollerTimer) return pollerTimer
    pollerTimer = setInterval(() => {
      if (pollerBusy) return
      pollerBusy = true
      void pollOnce().finally(() => { pollerBusy = false })
      if (!chatBusy) {
        chatBusy = true
        void pollChat().finally(() => { chatBusy = false })
      }
    }, Math.max(250, Number(intervalMs) || 500))
    pollerTimer.unref?.()
    void pollOnce()
    void pollChat()
    return pollerTimer
  }
  function stopPoller () {
    if (pollerTimer) clearInterval(pollerTimer)
    pollerTimer = null
  }

  const runtime = {
    version: RUNTIME_VERSION,
    workspace,
    stateDir: (store && store.dir) || null,
    tools: toolList,
    toolCount: toolList.length,
    store,
    hub,
    cr,
    interrupts,
    emergency,
    usage,
    inventory,
    agentStore,
    jobs,
    registry,
    invoke,
    readChatHistory,
    pollOnce,
    pollChat,
    startPoller,
    stopPoller,
    mirrorEnv,
    capText,
    errorBody,
    textOfBinary,
    /** Tool list for `zff-mc tool list` (brief, no schema by default). */
    listTools ({ full = false } = {}) {
      return toolList.map((t) => (full
        ? { name: t.name, description: t.description, schema: t.schema }
        : { name: t.name, description: t.description }))
    },
    getTool (name) {
      return toolList.find((t) => t.name === String(name || '')) || null
    },
    /** Generated metadata: aliases/deprecated/tier/status/schema. */
    manifest () {
      return buildManifest(toolList, { version: RUNTIME_VERSION })
    },
    resolveToolName (name) {
      return resolveToolName(name, buildManifest(toolList, { version: RUNTIME_VERSION }))
    },
    async init () {
      await hub.ensureRulesFile()
      await loadChatState()
      await loadJobsState()
      await loadEmergencyState()
      if (typeof store.initialize === 'function') await store.initialize()
    },
  }
  return runtime
}

/** Normalize the bridge's chat_history shapes (same tolerance as the old plugin's chat.mjs). */
export function normalizeChatMessages (payload) {
  const list = Array.isArray(payload)
    ? payload
    : (Array.isArray(payload?.messages) ? payload.messages
      : (Array.isArray(payload?.data?.messages) ? payload.data.messages
        : (Array.isArray(payload?.json?.messages) ? payload.json.messages : [])))
  const num = (v) => {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  const out = []
  for (const m of list) {
    if (!m || typeof m !== 'object') continue
    out.push({
      time: num(m.time) ?? num(m.ts) ?? num(m.at) ?? 0,
      type: String(m.type ?? 'chat'),
      sender: m.sender !== undefined && m.sender !== null ? String(m.sender) : (m.who !== undefined ? String(m.who) : null),
      text: String(m.text ?? m.message ?? ''),
      outgoing: m.outgoing === true || m.self === true,
    })
  }
  return out
}
