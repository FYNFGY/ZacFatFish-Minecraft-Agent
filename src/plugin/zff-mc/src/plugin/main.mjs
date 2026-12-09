/**
 * ZFF MC —— DSH 插件主体（Node / ESM）
 * ============================================================================
 * 这个插件做四件事（对应 Ph6 M4 的四条验收）：
 *   ① **自动续跑**：CR 每轮输出停止后注入续跑文案（刹车规则见 src/brakes.mjs）；
 *   ② **提示词三件套**：A/B/C 三份 `.md` 拼进每轮请求的消息最前面（`agent/pre-step`）；
 *   ③ **管理员下线** `zff_shutdown`：用只读 `chat_history` 复核 `adminPlayers`，通过才写 terminated；
 *   ④ **启动器**：给 `versions/<ver>` 上推两级拼出 java 启动命令（只拼不跑，除非显式 launch）。
 *
 * ── 三条"证据驱动"的硬决定（详见 docs/ph6/PH6-M0.5-PLUGIN-API.md）────────────────
 *   A. **没有 turn-end 钩子**（whale_craft 全仓库 0 命中）→ 用 `setInterval` 看 `agent.status`，
 *      `running → 非 running` 的那一跳算"本轮结束"。⚠️ 定时器回调里抛错是 uncaughtException，
 *      会把宿主带走 ⇒ 每个 tick 都 try/catch（whale_craft 踩过：watchdog.mjs:282）。
 *   B. **注入只用两条已验证通道**：`agent.steer(plugin 消息)`（空闲会起一轮）+ 改写
 *      `agent/pre-step` 的 `decision.messages`（本步立即生效）。**不挂** `system-prompt/assemble`
 *      （载荷形状未验证，见文档 §1 末尾）。
 *   C. **消息的 `source.kind` 必须是 `plugin:zff-mc`**：v4 会话格式拒收裸露的 `'plugin'`，
 *      而宿主 `createUserMessage` 对 source 原样透传、不会替你修（whale_craft/src/user-message.mjs:19-23）。
 *
 * ── 依赖约束 ─────────────────────────────────────────────────────────────
 *   本文件**不 import 任何 `@deepseek-ai/*`**（它们是 optional peer，装上别人的机器就解析不到，
 *   会在模块链接期把插件搞挂）。宿主服务一律 `ctx.get()` 现取 + try/catch。
 * ============================================================================
 */
import { spawn as nodeSpawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  DEFAULT_BRAKES,
  decideResume, settleStreaks, streakLevel, isInjectingAction,
} from '../brakes.mjs'
import {
  PROMPT_SLOTS, slotMeta, isBlankPrompt,
  composePrompt, readBundle, readSlot,
  promptsSnapshot, saveSlot, resetSlot, userPromptDir,
} from '../prompts.mjs'
import { readRuntimeSnapshot, setPaused, runtimeDir } from '../runtime.mjs'
import {
  DEFAULT_PAUSE_REGEX, detectPauseVote, normalizeChatMessages,
} from '../chat.mjs'
import { verifyAdminAndMark } from '../shutdown.mjs'
import { applySettings, mergeSettings, readSettings, sanitizeSettingsPatch, settingsView, writeSettings } from '../settings.mjs'
import { createToolRuntime } from '../tool-core/runtime.mjs'
import { selectInstance } from '../tool-core/bridge-client.mjs'
import { makeTool } from '../tool-def.mjs'
import { parseToolInvocation } from '../client/cli-command.mjs'
import { LoopRuntime } from '../loop/loop-runtime.mjs'
import { SessionMemory } from '../loop/session-memory.mjs'
import { ROOT_TOOL_NAMES, ROOT_TOOL_SPECS } from '../root-tools/index.mjs'
import { ClientApi } from './client-sdk.mjs'
import { buildCliView, buildPlayerView } from './cli-view.mjs'
import { readRun, writeRun } from '../run.mjs'
import { buildTeam } from '../team.mjs'

import {
  name, inject, SOURCE_KIND, ALLOWED_HOST_TOOLS, READONLY_GAME_TOOLS, HIDE_HOST_TOOLS,
  DEFAULT_CONFIG, normalizeConfig, Config, readDshHome,
} from './config.mjs'

/**
 * Remove values the DSH JSON boundary cannot represent (undefined, NaN,
 * Infinity, cycles). Native Harness tools bypass the text renderer, so every
 * plugin tool return must pass through this before it reaches the host.
 */
const losslessJson = (value, seen = new WeakSet()) => {
  if (value === null) return null
  const t = typeof value
  if (t === 'string' || t === 'boolean') return value
  if (t === 'number') return Number.isFinite(value) ? value : null
  if (t === 'bigint') return value.toString()
  if (t === 'undefined' || t === 'function' || t === 'symbol') return undefined
  if (t !== 'object') return String(value)
  if (seen.has(value)) return undefined
  seen.add(value)
  if (Array.isArray(value)) {
    return value.map((v) => {
      const x = losslessJson(v, seen)
      return x === undefined ? null : x
    })
  }
  if (value instanceof Date) return value.toISOString()
  const out = {}
  for (const [k, v] of Object.entries(value)) {
    const x = losslessJson(v, seen)
    if (x !== undefined) out[k] = x
  }
  return out
}

/* ══════════════════════════════════════════════════════════════════════════
 * 插件实例
 * ══════════════════════════════════════════════════════════════════════════ */

/**
 * 造一个插件实例（**不自启定时器**，方便自检拿假 ctx 直接驱动）。
 * @param {{
 *   ctx:any, config?:object,
 *   now?:()=>number,
 *   fetchImpl?:Function,
 *   spawnImpl?:Function,
 *   logger?:(msg:string)=>void,
 *   pkgRoot?:string,
 * }} o
 */
export function createZffPlugin ({ ctx, config = {}, now = () => Date.now(), fetchImpl = globalThis.fetch, spawnImpl = nodeSpawn, logger = null, pkgRoot = null, readChatImpl = null } = {}) {
  const cfg = normalizeConfig(config)
  const homeDir = readDshHome(ctx)
  // 玩家在设置页改的东西（启动器/刹车/管理员/关键词）存在 <DSH_HOME>/zff-mc/settings.json，
  // 优先于 profile 里的静态 config —— 保存即生效，不需要重启、也不需要碰 profile。
  applySettings(cfg, readSettings(homeDir))
  /** 本次 DSH 启动的 id：运行开关（▶/⏸）用它判断"关掉 DSH 后复位" */
  const BOOT_ID = randomUUID()

  /**
   * M0：不再有 旧后台 配置快照 / 心跳。离线环境开关改为 `offlineEnv`，
   * 任何字段都不会启动进程或监听端口。
   */
  /** 插件根目录（CLI、手册都在这里）；`pkgRoot` 参数只覆盖 defaults/，不改变插件根。 */
  const pluginRoot = fileURLToPath(new URL('../../', import.meta.url))

  /** 会话 id（DSH 的 agent.id 就是 session id） */
  const sessionIdOf = (agent) => {
    const id = agent?.id ?? agent?.session?.id ?? null
    return id == null ? null : String(id)
  }

  /**
   * 读某个会话的 ▶/⏸ 状态（文件在 <workspace>/runtime/zff-run.json）。
   * 🔴 2026-11-01 需求 1：**按会话读**。以前只按工作区，导致"同一工作区新开一个对话"直接继承
   *   上一次的 running → 点进去就被续跑叫醒。现在只有按过 ▶ 的那个会话才是 running。
   */
  const runStateOf = (agent) => {
    const ws = workspaceOf(agent)
    if (!ws) return { state: 'idle', at: 0, file: null, sessionId: null }
    try { return readRun(ws, BOOT_ID, sessionIdOf(agent)) } catch { return { state: 'idle', at: 0, file: null, sessionId: null } }
  }

  const zffHome = join(homeDir, 'zff-mc')
  const promptDir = cfg.promptDir ?? userPromptDir(homeDir)
  const defaultsRoot = pkgRoot ?? join(pluginRoot, 'defaults')
  const completionPromptDir = cfg.completionPromptDir || join(promptDir, 'completion')
  const completionDefaultsRoot = join(defaultsRoot, 'completion')
  const isCompletionPreset = (agent) => presetIdOf(agent) === cfg.completionPreset
  const promptModeOf = (agent) => {
    const st = stateOf(agent)
    return st?.promptMode === 'completion' || isCompletionPreset(agent) ? 'completion' : 'server'
  }
  const promptPathsForMode = (mode) => mode === 'completion'
    ? { mode, dir: completionPromptDir, pkgRoot: existsSync(completionDefaultsRoot) ? completionDefaultsRoot : defaultsRoot }
    : { mode: 'server', dir: promptDir, pkgRoot: defaultsRoot }
  const promptPaths = (agent) => promptPathsForMode(promptModeOf(agent))
  const logFile = join(zffHome, 'logs', 'zff-mc.log')
  /** 最近一次用到的工作目录：没有会话时全局心跳也要知道往哪打（需求 6） */
  const lastWsFile = join(zffHome, 'zff-workspace.json')
  const readLastWs = () => { try { return JSON.parse(readFileSync(lastWsFile, 'utf8')).workspace ?? null } catch { return null } }
  const writeLastWs = (ws) => { try { mkdirSync(zffHome, { recursive: true }); writeFileSync(lastWsFile, JSON.stringify({ workspace: ws, at: Date.now() }), 'utf8') } catch { /* 尽力 */ } }

  /** @type {Map<string, any>} agentId → 每会话状态 */
  const agents = new Map()
  /** 待投递的插件提示行（steer 不可用/失败时的降落伞，在 pre-step 里送出去） */
  const pendingNotices = []
  /** 每个 agent 的提示词台账（已投的指纹） */
  const promptLedger = new WeakMap()
  /** 每个 agent 的 restrict disposer（"黏"的限制，切模式要手动撤销） */
  const restrictByAgent = new WeakMap()
  /** 同一个 disposer 的强引用列表（WeakMap **不可遍历**，stop() 用它收尾） */
  const restrictReleases = new Set()
  /** 每个 agent 上次的工具策略档位（幂等） */
  const policyKind = new WeakMap()
  /** 聊天缓存（避免每次 turn-end 都读一次 bridge） */
  let chatCache = { at: 0, ok: false, messages: [], error: null }

  let terminated = false
  let started = false
  let timer = null
  let deathTimer = null
  let routeDisposer = null
  let guardDisposer = null
  /** 诊断：最近一次决策 / 最近一次注入 */
  const diagnostics = { lastDecision: null, lastInject: null, injected: 0, skipped: 0, errors: [] }

  /** L1/L2: load the manual once per plugin process, then inject only a short digest. */
  let manualCache = null
  const manualFact = () => {
    if (!manualCache) {
      try {
        const text = readFileSync(join(pluginRoot, 'AI PLAYER MANUEL.md'), 'utf8')
        manualCache = {
          hash: hashString(text).slice(0, 8),
          bytes: Buffer.byteLength(text, 'utf8'),
          sections: (text.match(/^##\s+/gm) || []).length,
        }
      } catch {
        manualCache = { hash: 'missing', bytes: 0, sections: 0 }
      }
    }
    return `Manual v${manualCache.hash} loaded (${manualCache.bytes} bytes, ${manualCache.sections} sections); L2 digest only, use zff-mc manual --section for details`
  }

  /* ── 日志（**绝不抛**）────────────────────────────────────────────── */
  let logRolled = false
  const log = (msg) => {
    const line = `[${new Date(now()).toISOString()}] ${msg}`
    try { logger?.(line) } catch { /* 日志失败不影响主流程 */ }
    try {
      try { mkdirSync(join(zffHome, 'logs'), { recursive: true }) } catch { /* 已存在 */ }
      // 超过 4 MB 就**从头开始**（一次会话只滚一次，避免把日志写成无限大）
      try {
        if (!logRolled && existsSync(logFile) && statSync(logFile).size > 4 * 1024 * 1024) {
          logRolled = true
          writeFileSync(logFile, `[${new Date(now()).toISOString()}] [rolled] 上一个 4 MB 已丢弃\n`, 'utf8')
        }
      } catch { /* 滚不动就算了 */ }
      appendFileSync(logFile, line + '\n', 'utf8')
    } catch { /* 磁盘写不了也不能带崩插件 */ }
  }
  const pushError = (where, e) => {
    const text = `${where}: ${e?.message ?? e}`
    diagnostics.errors.push({ at: now(), text })
    if (diagnostics.errors.length > 30) diagnostics.errors.shift()
    log(`⚠️ ${text}`)
  }

  /* ── 宿主服务现取（绝不缓存到判据里）──────────────────────────────── */
  const service = (key) => { try { return ctx?.get?.(key) ?? null } catch { return null } }

  /** 会话工作区：优先 agent 的 header.cwd，其次配置兜底 */
  /**
   * 这个会话是不是**子代理**（SR / AR / ESRC）？
   * DSH 的子代理是独立会话，header 带 parentSessionId；插件只该伺候根会话（CR）。
   * 字段拿不到时返回 false（宁可多管，也不要把 CR 误判成子代理）。
   */
  const isChildSession = (agent) => {
    try {
      const h = agent?.session?.header ?? {}
      if (typeof h.parentSessionId === 'string' && h.parentSessionId.trim()) return true
      if (h.parent && typeof h.parent === 'object' && h.parent.id) return true
      // 宿主版本不同，父会话字段可能直接挂在 agent 上（P7-6 真机：header 里没有）。
      if (typeof agent?.parentSessionId === 'string' && agent.parentSessionId.trim()) return true
      if (typeof agent?.parentId === 'string' && agent.parentId.trim()) return true
      if (agent?.parent && typeof agent.parent === 'object' && agent.parent.id) return true
      return false
    } catch { return false }
  }
  const workspaceOf = (agent) => {
    // 显式配置优先：插件读写的 runtime/*.json 必须与 zff-mc CLI 的 --workspace 是同一个目录。
    // 会话 header.cwd 可能是另一个工作区（实测 D:\mc vs D:\MC Agent Play），两边不一致时
    // "玩家说话立即唤醒 / 暂停 / 掉线"三条刹车会静默失效。
    if (cfg.workspaceDir) return cfg.workspaceDir
    const cwd = agent?.session?.header?.cwd
    if (typeof cwd === 'string' && cwd.trim()) return cwd.trim()
    return null
  }

  /* ── M0：in-process tool runtime + zff-mc CLI 调用 ─────────────────── */
  let toolRuntime = null
  let runtimeWorkspace = null
  let runtimeReady = false
  /** 是否已经把原生 zff__* 游戏工具注册到 Harness tool service。 */
  let nativeToolsRegistered = false
  let runtimeError = null
  let activeWorkspace = null

  /* ── Integrated standalone client ────────────────────────────────────────
   * The plugin package carries src/client/cli.mjs. zff_client first attaches to a
   * running client server; when none exists it starts the embedded one, so the
   * plugin is self-contained. The AI still only sees the plugin proxy.
   */
  let embeddedClient = null
  const clientHomeFor = (ws) => process.env.ZFF_CLIENT_HOME
    || embeddedClient?.home
    || join(ws || cfg.workspaceDir || process.cwd(), '.zff-client')

  const startEmbeddedClient = async (ws) => {
    const home = clientHomeFor(ws)
    if (embeddedClient?.child && !embeddedClient.child.killed) {
      return { home, pid: embeddedClient.child.pid, already: true }
    }
    const cliCandidates = [
      join(pluginRoot, 'src/client/cli.mjs'),
      join(pluginRoot, '..', '..', 'client/cli.mjs'),
    ]
    const cli = cliCandidates.find((p) => existsSync(p))
    if (!cli) {
      throw new Error(`integrated client missing (looked for ${cliCandidates.join(', ')})`)
    }
    const child = spawnImpl(cliNode(), [
      cli, 'serve', '--home', home, '--workspace', ws || cfg.workspaceDir || process.cwd(), '--port', '0',
    ], {
      windowsHide: true,
      env: { ...process.env, ZFF_CLIENT_HOME: home },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    embeddedClient = { child, home }
    child.on?.('exit', () => { if (embeddedClient?.child === child) embeddedClient = null })
    const deadline = now() + 20_000
    let lastError = null
    while (now() < deadline) {
      try {
        const api = new ClientApi({ home })
        await api.status()
        return { home, pid: child.pid, already: false }
      } catch (e) {
        lastError = e
        await new Promise((r) => setTimeout(r, 250))
      }
    }
    try { child.kill?.() } catch { /* best effort */ }
    embeddedClient = null
    throw new Error(`integrated client did not start: ${lastError?.message || 'timeout'}`)
  }

  /**
   * A client server can be alive but not attached yet. Pick a live, unoccupied Bridge
   * instance and attach it; this is what makes "CLI plugin" one-click instead of requiring
   * the agent to discover and connect manually.
   */
  const connectLiveClient = async (api) => {
    let s = await api.status()
    if (s?.connected) return s
    try {
      const list = await api.instances()
      const live = (Array.isArray(list?.instances) ? list.instances : [])
        .filter((x) => x && x.live && !x.occupied)
      if (live.length === 1) {
        await api.connect(live[0].id)
        s = await api.status()
      }
    } catch { /* status is still a truthful answer */ }
    return s
  }

  const ensureClientApi = async (ws, { start = true } = {}) => {
    const home = clientHomeFor(ws)
    let api
    try {
      api = new ClientApi({ home })
      const s = await connectLiveClient(api)
      return { api, home, started: false, status: s }
    } catch (e) {
      // A stale client.json is common after a DSH restart: the file exists, but the old
      // client process is gone. `fetch failed` / `disconnected` must also trigger a fresh
      // embedded client, not just the "file missing" error.
      const code = String(e?.code || '')
      const recoverable = !code
        || ['client_not_running', 'bad_endpoint', 'disconnected', 'unauthorized', 'timeout'].includes(code)
        || code.startsWith('http_')
        || /fetch failed|ECONN|socket|timeout/i.test(String(e?.message || ''))
      if (!start || !recoverable) throw e
      await startEmbeddedClient(ws)
      // Server startup and client.json are not atomic; retry the status a few times.
      let last = e
      for (let i = 0; i < 12; i++) {
        try {
          const startedApi = new ClientApi({ home })
          const s = await connectLiveClient(startedApi)
          return { api: startedApi, home, started: true, status: s }
        } catch (err) {
          last = err
          await new Promise((r) => setTimeout(r, 250))
        }
      }
      throw last
    }
  }

  /**
   * Native tools may start before the game bridge heartbeat is visible. Discover a
   * single live instance and attach it, mirroring `zff__mc_attach` without a model turn.
   */
  const attachBridgeIfPossible = async (rt) => {
    if (cfg.offlineEnv) return false
    if (!rt?.store || rt.store.active) return false
    try {
      const clients = await rt.store.describeInstances(false, { includeMeta: true })
      const pick = selectInstance(clients, { playerName: cfg.launcher?.playerName })
      if (!pick.ok || !pick.instance?.path) return false
      await rt.store.attach({ instanceFile: pick.instance.path })
      log(`Harness 自动附加 Bridge：${pick.instance.path}`)
      return true
    } catch { return false }
  }

  /**
   * The long-lived runtime behind the 134 native `zff__*` plugin tools.
   * Keeping it in-process preserves ChatHub/EmergencyState across turns (the old 旧后台
   * did that too); the CLI remains a separate, stateless-per-call entry over the same core.
   */
  const ensureRuntime = async (ws) => {
    const target = String(ws || '').trim()
    if (!target) throw new Error('no_workspace')
    if (toolRuntime && runtimeWorkspace === target) {
      if (!runtimeReady) {
        await toolRuntime.init()
        toolRuntime.startPoller(500)
        runtimeReady = true
      }
      activeWorkspace = target
      return toolRuntime
    }
    try { toolRuntime?.stopPoller?.() } catch { /* 尽力 */ }
    const rt = createToolRuntime({
      workspace: target,
      log: (m) => log(String(m)),
      persistChat: false,
    })
    await rt.init()
    rt.startPoller(500)
    toolRuntime = rt
    runtimeWorkspace = target
    runtimeReady = true
    runtimeError = null
    activeWorkspace = target
    log(`工具核心已就绪（workspace=${target}，tools=${rt.toolCount}，CLI=${cliPath()}）`)
    return rt
  }

  /** One loop runtime per session/workspace. */
  const loops = new Map()
  const getLoop = async (agent, ws) => {
    const rt = await ensureRuntime(ws)
    const sid = sessionIdOf(agent) || 'default'
    const key = sid + '|' + ws
    let loop = loops.get(key)
    if (!loop) {
      loop = new LoopRuntime({ runtime: rt, workspace: ws, sessionId: sid, now })
      loops.set(key, loop)
    }
    return loop
  }
  const cliPath = () => String(cfg.cli?.path || join(pluginRoot, 'src', 'cli.mjs'))
  const cliNode = () => {
    const explicit = cfg.cli?.nodePath || process.env.ZFF_MC_NODE || process.env.NODE
    if (explicit) return String(explicit)
    const exec = String(process.execPath || '')
    if (/node(?:\.exe)?$/i.test(exec)) return exec
    const candidates = [
      join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs', 'node.exe'),
      join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'nodejs', 'node.exe'),
      'D:\\Node\\node.exe',
    ]
    for (const p of candidates) if (existsSync(p)) return p
    return 'node'
  }

  /**
   * Run `zff-mc <args> --workspace <ws>` and parse the last stdout line as JSON.
   * Never throws; a CLI failure is a normal `{ok:false, error}` result.
   */
  const runCliJson = async (args, ws, { timeoutMs = Number(cfg.cli?.timeoutMs) || 12_000 } = {}) => {
    const target = String(ws || activeWorkspace || cfg.workspaceDir || process.cwd())
    return await new Promise((resolve) => {
      let child = null
      let done = false
      let out = ''
      let err = ''
      const finish = (r) => {
        if (done) return
        done = true
        resolve(r)
      }
      try {
        child = spawnImpl(cliNode(), [cliPath(), ...args, '--workspace', target], {
          windowsHide: true,
          env: { ...process.env, ZFF_MC_MANUAL: join(pluginRoot, 'AI PLAYER MANUEL.md') },
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      } catch (e) {
        return finish({ ok: false, error: 'cli_spawn_failed', message: String(e?.message ?? e), json: null, code: null })
      }
      if (!child || typeof child.on !== 'function' || !child.stdout) {
        return finish({ ok: false, error: 'cli_spawn_failed', message: 'spawn did not return a child process with stdio', json: null, code: null })
      }
      const timer = setTimeout(() => {
        try { child?.kill?.() } catch { /* 尽力 */ }
        finish({ ok: false, error: 'cli_timeout', message: `zff-mc ${args.join(' ')} timed out`, json: null, code: null })
      }, Math.max(2000, timeoutMs))
      timer.unref?.()
      child?.stdout?.on?.('data', (b) => { out += String(b) })
      child?.stderr?.on?.('data', (b) => { err += String(b) })
      child?.on?.('error', (e) => {
        clearTimeout(timer)
        finish({ ok: false, error: 'cli_spawn_failed', message: String(e?.message ?? e), json: null, code: null })
      })
      child?.on?.('close', (code) => {
        clearTimeout(timer)
        const text = String(out || '').trim()
        const line = text ? text.split(/\r?\n/).filter(Boolean).slice(-1)[0] : ''
        let json = null
        try { json = line ? JSON.parse(line) : null } catch { /* 下面统一报 */ }
        if (!json) {
          return finish({ ok: false, error: 'cli_bad_json', message: 'zff-mc stdout was not JSON', stdout: text.slice(0, 500), stderr: err.slice(0, 500), code })
        }
        finish({ ok: true, json, code, stderr: err })
      })
    })
  }

  /** Client discovery via the CLI; falls back to the same core in-process if CLI is unavailable. */
  const checkClients = async (ws) => {
    if (cfg.clientOnly) {
      let apiStatus = null
      let home = null
      try {
        const got = await ensureClientApi(ws)
        home = got.home
        apiStatus = await got.api.status()
        if (apiStatus?.connected) {
          return { ok: true, source: 'standalone', json: apiStatus, clients: apiStatus.instance ? [apiStatus.instance] : [], selected: apiStatus.instance || null, home }
        }
      } catch { /* fall through to the direct CLI/bridge probe */ }
      // A client API can be stale or disconnected while the Bridge itself is perfectly usable
      // (this is exactly what made the UI say "menu" while game tools still worked). Probe the
      // CLI directly; only report a block when both paths fail.
      try {
        const r = await runCliJson(['clients', '--json'], ws)
        if (r.ok) {
          const j = r.json || {}
          const selected = j.selected || (Array.isArray(j.clients) && j.clients.length === 1 ? j.clients[0] : null)
          if (j.ok === true && Number(j.count || 0) > 0) {
            return { ok: true, source: 'cli-fallback', json: j, clients: Array.isArray(j.clients) ? j.clients : [], selected, home }
          }
        }
      } catch { /* report the client API result below */ }
      return {
        ok: false, source: 'standalone', json: apiStatus, clients: apiStatus?.instance ? [apiStatus.instance] : [],
        selected: null, home, reason: 'not_connected',
        message: 'standalone client is not connected and the bridge probe found no live instance',
      }
    }
    const r = await runCliJson(['clients', '--json'], ws)
    if (r.ok) {
      const j = r.json || {}
      const selected = j.selected || (Array.isArray(j.clients) && j.clients.length === 1 ? j.clients[0] : null)
      const ok = j.ok === true && Number(j.count || 0) > 0
      return {
        ok,
        source: 'cli',
        json: j,
        clients: Array.isArray(j.clients) ? j.clients : [],
        selected,
        reason: ok ? null : (j.selection?.reason || j.error || 'not_connected'),
        message: ok ? null : (j.selection?.message || j.message || 'no live Minecraft bridge registration'),
      }
    }
    try {
      const rt = await ensureRuntime(ws)
      const clients = await rt.store.describeInstances(false, { includeMeta: true })
      const pick = selectInstance(clients, { playerName: cfg.launcher?.playerName })
      return {
        ok: pick.ok,
        source: 'core',
        json: { ok: pick.ok, count: clients.filter((x) => x.live !== false).length, clients, selected: pick.instance || null, selection: { ok: pick.ok, reason: pick.reason, message: pick.message } },
        clients,
        selected: pick.instance || null,
        reason: pick.ok ? null : pick.reason,
        message: pick.ok ? null : pick.message,
        cliError: r,
      }
    } catch (e) {
      runtimeError = String(e?.message ?? e)
      return { ok: false, source: 'none', json: null, clients: [], selected: null, reason: 'cli_error', message: runtimeError, cliError: r }
    }
  }

  /** Human-readable blocked reason for prompt facts / UI / logs. */
  const explainBlocked = (blocked) => {
    if (!blocked) return 'ok'
    const kind = String(blocked.kind || '')
    const detail = blocked.detail ? `（${blocked.detail}）` : ''
    const map = {
      no_workspace: '这个会话没有工作目录，插件无法定位 runtime/。',
      not_connected: '没有检测到已经加载世界的 Minecraft 客户端：请先启动游戏并进入存档/服务器，再点「开始游戏」。',
      multiple_instances: '检测到多个 Minecraft 客户端，无法确定操作哪一个：只开一个客户端，或在设置里指定账号。',
      ambiguous_instance: '检测到同名的多个客户端，无法确定操作哪一个：只开一个客户端。',
      instance_not_found: '指定的客户端实例不存在或心跳已过期：请确认游戏仍在运行。',
      cli_missing: '找不到 zff-mc CLI：请确认插件安装完整（src/cli.mjs）。',
      cli_error: 'zff-mc CLI 调用失败：请查看插件日志。',
      cli_timeout: 'zff-mc CLI 超时：请确认 Node 进程没有被安全软件拦截。',
      no_goals: '没有可执行目标。',
    }
    return (map[kind] || `环境不可用（${kind}）`) + detail
  }

  /** Same shape as the `tool_usage` tool, read straight from runtime/tool-usage.json. */
  const toolUsageSnapshot = (ws, limit = 200) => {
    const n = Math.max(1, Math.min(1000, Number(limit) || 200))
    const file = ws ? join(String(ws), 'runtime', 'tool-usage.json') : null
    let raw = null
    try { raw = file ? JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) : null } catch { raw = null }
    const counts = raw && raw.counts && typeof raw.counts === 'object' ? raw.counts : {}
    const lastUsedAt = raw && raw.lastUsedAt && typeof raw.lastUsedAt === 'object' ? raw.lastUsedAt : {}
    const rows = Object.entries(counts)
      .map(([name, count]) => ({ name, count: Number(count) || 0, lastUsedAt: lastUsedAt[name] || null }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    return {
      ok: true,
      startedAt: Number(raw?.startedAt) || 0,
      totalCalls: Number(raw?.total) || 0,
      uniqueTools: rows.length,
      counts: rows.slice(0, n),
      truncated: rows.length > n,
      source: file,
      cli: true,
    }
  }

  /**
   * 当前会话的 preset id —— **每次现场问**（服务可能晚就绪；whale_craft/index.js:4139-4149 的教训）。
   * @returns {string|null}
   */
  const presetIdOf = (agent) => {
    // HTTP/UI requests can carry a session id before the agent object has been seen by the
    // plugin event stream. Such a synthetic agent is only created from the ZFF settings UI,
    // so bind it to the first configured mode instead of falling back to "standard".
    if (agent?.zffMode === true) return cfg.modePresets[0] || 'zff-mc'
    if (!agent?.ctx) return null
    try {
      let svc = service('agentPresets')
      if (!svc) { try { svc = agent.ctx.get?.('agentPresets') ?? null } catch { svc = null } }
      const id = svc?.composedPreset?.(agent.ctx)
      return typeof id === 'string' && id ? id : null
    } catch { return null }
  }

  const isZffMode = (agent) => {
    const id = presetIdOf(agent)
    return Boolean(id && cfg.modePresets.includes(id))
  }

  const statusOf = (agent) => {
    const s = agent?.status
    return typeof s === 'string' ? s : null
  }

  /** 会话事件数（"这一轮有没有产出"的代理指标；拿不到返回 null） */
  const eventCountOf = (agent) => {
    try {
      const ev = agent?.session?.snapshotEvents?.()
      return Array.isArray(ev) ? ev.length : null
    } catch { return null }
  }

  /* ── 聊天（只读）──────────────────────────────────────────────────── */
  /**
   * 读最近聊天（带 2.5 s 缓存；失败缓存 10 s，避免没有客户端时每 2 s 打一次）。
   * M0：不再经过 57611 daemon，直接走 in-process tool runtime 的 bridge chat_history。
   * @returns {Promise<{ok:boolean, messages:Array, error:string|null}>}
   */
  const readChat = async (t = now(), { force = false, workspace = null } = {}) => {
    const ttl = chatCache.ok ? 2500 : 10_000
    if (!force && chatCache.at && t - chatCache.at < ttl) return chatCache
    try {
      const ws = workspace || activeWorkspace || cfg.workspaceDir || workspaceOf(null)
      if (!ws) throw new Error('no_workspace')
      let raw
      if (cfg.clientOnly) {
        const { api } = await ensureClientApi(ws)
        const r = await api.call('chat_history', { limit: 80, __internal: true })
        raw = r?.result ?? r
      } else {
        const rt = await ensureRuntime(ws)
        raw = await rt.readChatHistory(80)
      }
      const messages = normalizeChatMessages(raw)
      chatCache = { at: t, ok: true, messages, error: null }
    } catch (e) {
      chatCache = { at: t, ok: false, messages: [], error: String(e?.message ?? e) }
    }
    return chatCache
  }

  /* ── 消息构造（**不 import 宿主包**）────────────────────────────────── */
  /**
   * 造一条"插件提示行"用的 UserMessage（形状逐字段对齐宿主 `createUserMessage`：
   * `role` / `content` / `source` / `id`，见 whale_craft/src/user-message.mjs:39-44）。
   * `source.kind` 必须是 v4 规范值 `plugin:zff-mc`。
   */
  const makeNoticeMessage = ({ text, summary, id }) => ({
    role: 'user',
    content: [{ type: 'text', text: String(text ?? '') }],
    source: { kind: SOURCE_KIND, form: 'notice', summary: String(summary ?? 'ZFF MC').slice(0, 120) },
    id: id ?? `zff-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`,
  })

  /* ── 注入：steer 优先，失败落 pendingNotices ───────────────────────── */
  /**
   * 注入一段文本。**只在"一轮结束/空闲"时调用**（steer 的语义是"空闲起一轮"）。
   * @returns {{via:'steer'|'pending'|'prompt'|'none', ok:boolean, error?:string}}
   */
  const inject = (agent, text, summary) => {
    const message = makeNoticeMessage({ text, summary })
    // ① 首选 agent.steer —— 空闲会起一轮（宿主文档原话，见 watchdog.mjs:614-617）
    if (agent && typeof agent.steer === 'function') {
      try {
        agent.steer(message)
        return { via: 'steer', ok: true }
      } catch (e) {
        pushError('agent.steer 注入失败（降级到 prompt / pending）', e)
      }
    }
    // ② 次选 sessionController.prompt（**用户来源**消息；只有拿不到 steer 时才走这条）
    const sc = service('sessionController')
    if (sc && typeof sc.prompt === 'function' && agent?.id) {
      try {
        const p = sc.prompt({
          requestId: `zff-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          sessionId: agent.id,
          mode: 'steer',
          content: [{ type: 'text', text }],
        }, new AbortController().signal)
        if (p && typeof p.catch === 'function') p.catch((e) => pushError('sessionController.prompt 异步失败', e))
        return { via: 'prompt', ok: true }
      } catch (e) {
        pushError('sessionController.prompt 注入失败', e)
      }
    }
    // ③ 兜底：留给下一个 pre-step（与用户那句同批送出）
    pendingNotices.push({ text, summary, at: now() })
    if (pendingNotices.length > 8) pendingNotices.shift()
    return { via: 'pending', ok: true }
  }

  /* ── Ph7 环境自举：工作目录里的 旧后台服务 / 游戏实例 ───────────────── */
  /** agent → 最近一次环境快照（给提示词用，不进 st） */
  const envByAgent = new WeakMap()
  /** 每个 agent 的上次检查时间（tick 每 2 s 跑一次，别每次都比 health） */
  const envCheckedAt = new Map()
  const ENV_CHECK_MS = 3000

  /**
   * 检查/自举「工作目录里的 旧后台 环境」，并按**配置的离线账号**选实例。
   * 结果写 `st.env`；状态从"可用"变"不可用"时注入一条提示（让模型转告玩家），然后停下。
   * 绝不抛：调用点在 tick 里。
   */
  const refreshEnv = async (st, t = now()) => {
    const agent = st?.agent
    if (isChildSession(agent)) { st.env = { at: t, workspace: workspaceOf(agent), server: null, instance: null, blocked: null, child: true }; return st.env }
    const ws = workspaceOf(agent)
    const prev = st?.env ?? null
    try { st.run = runStateOf(agent) } catch { st.run = { state: 'idle', at: 0 } }
    // 关掉环境自举（`offlineEnv:true`）时完全不动：离线自检靠它不碰网络、不 spawn
    if (cfg.offlineEnv === true) {
      st.env = { at: t, workspace: ws, server: null, instance: null, blocked: null, disabled: true }
      envByAgent.set(agent, st.env)
      return st.env
    }
    if (cfg.clientOnly) {
      try {
        const c = await checkClients(ws)
        st.env = {
          at: t, workspace: ws,
          server: c.selected || null,
          instance: c.ok ? c.selected : null,
          blocked: c.ok ? null : { kind: c.reason || 'not_connected', detail: c.message || 'standalone client is not connected' },
          source: 'standalone', checkedAt: t,
        }
      } catch (e) {
        st.env = { at: t, workspace: ws, server: null, instance: null, blocked: { kind: 'client_not_running', detail: e.message }, source: 'standalone', checkedAt: t }
      }
      envByAgent.set(agent, st.env)
      return st.env
    }
    if (!ws) {
      st.env = { at: t, workspace: null, server: null, instance: null, blocked: { kind: 'no_workspace' } }
      envByAgent.set(agent, st.env)
      return st.env
    }
    if (prev && t - Number(prev.at ?? 0) < ENV_CHECK_MS) return prev
    const base = { kind: 'cli', ok: true, runtimeVersion: null, tools: 134, workspace: ws, cli: cliPath() }
    let server = base
    let blocked = null
    let instance = null
    try {
      if (cfg.clientOnly) {
        const c = await checkClients(ws)
        if (c.ok) instance = c.selected
        else blocked = { kind: c.reason || 'not_connected', detail: c.message || 'standalone client is not connected' }
        st.env = {
          at: t, workspace: ws,
          server: { ...base, source: 'standalone', clients: Array.isArray(c.clients) ? c.clients.length : 0 },
          instance, blocked, checkedAt: t, source: 'standalone',
        }
      } else {
      const rt = await ensureRuntime(ws)
      server = { ...base, runtimeVersion: rt.version, tools: rt.toolCount }
      const clients = await rt.store.describeInstances(false, { includeMeta: true })
      const pick = selectInstance(clients, { playerName: cfg.launcher?.playerName })
      if (pick.ok) {
        instance = pick.instance
      } else {
        // 报错要带上下文：现存客户端、最近过期的心跳、实例目录，玩家能分清"没开"和"心跳停了"。
        const seen = clients.map((i) => `${i.username ?? '?'}@${i.port}${i.inWorld ? '(world)' : '(menu)'}`).join('、')
        let recent = ''
        try {
          // Do not probe dead ports here: 60 stale registrations × 1.2 s would freeze the tick.
          const old = await rt.store.listInstances(true)
          const expired = old.filter((i) => i && !i.live).slice(0, 4)
          if (expired.length) {
            recent = '；最近见过但已过期的实例：' + expired.map((i) => {
              const sec = Math.max(0, Math.round(Number(i.ageMs ?? 0) / 1000))
              return `${i.username ?? '?'}@${i.port}（最后心跳 ${sec}s 前）`
            }).join('、')
          }
        } catch { /* 只是补充信息 */ }
        blocked = {
          kind: pick.reason,
          detail: `${pick.message ?? ''}${seen ? `；现存实例：${seen}` : ''}${recent}${rt.store.dir ? `；实例目录：${rt.store.dir}` : ''}`,
          matches: pick.candidates?.length ?? 0,
        }
      }
      st.env = { at: t, workspace: ws, server, instance, blocked, checkedAt: t, source: 'cli-core' }
      }
    } catch (e) {
      pushError('客户端环境检查失败（已吞）', e)
      runtimeError = String(e?.message ?? e)
      blocked = { kind: 'cli_error', detail: runtimeError }
      st.env = { at: t, workspace: ws, server, instance: null, blocked, checkedAt: t, source: 'cli-core' }
    }
    envByAgent.set(agent, st.env)
    // Ph7.2：玩家先点了 ▶、游戏后进的世界 —— 进世界这一刻补一次唤醒（只一次）
    try {
      if (st.pendingStart === true && st.env?.instance?.inWorld && (st.run?.state ?? 'idle') === 'running') {
        st.pendingStart = false
        inject(agent, (cfg.clientOnly && !cfg.forceHarnessTools)
          ? '[ZFF MC] 客户端已进世界，开始干活：先 zff_client {action:"status"}，必要时 serve/connect，再 chat_turn。'
          : '[ZFF MC] 客户端已进世界，开始干活：先 zff__get_state，再 chat_turn。', 'ZFF MC：客户端已进世界')
        log('检测到客户端进世界：补发一次开始唤醒')
      }
    } catch (e) { pushError('补发开始唤醒失败', e) }
    // M0：本会话一个 zff__* 都没有（插件游戏工具注册失败）
    //   → 把开关置回 ▶（不续跑）+ 提示玩家重启 DSH。只有"明确数到 0"才动，拿不到就不猜。
    try {
      const n = isZffMode(agent) && (!cfg.clientOnly || cfg.forceHarnessTools) ? countGameTools(agent) : null
      if (n === 0 && (st.run?.state ?? 'idle') === 'running') {
        writeRun(ws, 'idle', 'no-game-tools', BOOT_ID, t)
        const wasRunning = (st.run?.state ?? 'idle') === 'running'
        st.run = { state: 'idle', at: t, by: 'no-game-tools' }
        if (wasRunning) {
          inject(agent, '[ZFF MC] 本会话没有注册任何游戏工具（zff__*）：插件的工具核心没有加载成功。请**完全退出 DSH 再打开**；如果仍然没有，查看 DSH 插件日志里的 `zff-mc` 错误。', 'ZFF MC：缺少游戏工具')
        }
        st.env = { ...(st.env || {}), sessionHint: 'missing_plugin_game_tools' }
        log('检测到 0 个 zff__*：运行开关已置回 ▶，并提示玩家重启 DSH')
      }
    } catch (e) { pushError('检测游戏工具数量失败（忽略）', e) }
    const prevKind = prev?.blocked?.kind ?? null
    const nextKind = st.env.blocked?.kind ?? null
    if (nextKind && nextKind !== prevKind) {
      // 2026-11-01 实测：新会话第一次 tick 时 prevKind=null → 这里会注入一条"环境不可用"，
      // 玩家看到的就是"点进对话就被唤醒"。现在：没按 ▶ 就**只写日志，不注入**。
      log(`环境阻塞（${nextKind}）：${explainBlocked(st.env.blocked)}`)
      if ((st.run?.state ?? 'idle') === 'running') {
        const text = `[ZFF MC] 现在不能操作游戏：${explainBlocked(st.env.blocked)}\n`
          + '请把原因原样告诉玩家，然后**停下等玩家处理**；不要尝试调用任何游戏工具，也不要继续旧计划。'
        try { inject(agent, text, 'ZFF MC：环境不可用') } catch (e) { pushError('环境提示注入失败', e) }
      }
    } else if (!nextKind && prevKind) {
      if ((st.run?.state ?? 'idle') === 'running') { log('环境已恢复：可以接管游戏了') } else { log('环境已恢复（未开始游戏，不注入提示）') }
    }
    return st.env
  }
  /* ── 续跑：一次 turn-end 的完整判定 ─────────────────────────────────── */
  /**
   * 处理"一轮结束"。**自检直接调这个**，不需要真宿主。
   * @param {any} st      会话状态（agents 里的那个对象）
   * @param {number} t
   * @param {{messages?:Array}} [opts] 可选：注入聊天（自检用；不给就读 daemon）
   * @returns {Promise<{action:string, reason:string, text:string|null, via?:string}>}
   */
  const handleTurnEnd = async (st, t = now(), opts = {}) => {
    // 只有真的有一轮结束过，后面才允许 tick 继续注入续跑（否则"刚打开对话"就会被叫醒）
    st.turnEndSeen = true
    const agent = st?.agent
    const decideBase = {
      now: t,
      terminated: terminated === true,
      presetId: presetIdOf(agent),
      modePresets: cfg.modePresets,
      paused: false,
      env: { known: false },
      job: null,
      flagUserChat: false,
      idleStreak: st?.idleStreak ?? 0,
      selfStreak: st?.selfStreak ?? 0,
      lowPower: st?.lowPower === true,
      lastInjectAt: st?.lastInjectAt ?? 0,
      minIntervalMs: cfg.minIntervalMs,
      lowPowerIntervalMs: cfg.lowPowerIntervalMs,
      idleStreakLimit: cfg.idleStreakLimit,
      selfStreakLimit: cfg.selfStreakLimit,
      staleMaxMs: cfg.staleMaxMs,
      envBlocked: st?.env?.blocked ?? null,
      runState: st?.run?.state ?? runStateOf(agent).state,
      requireRunSwitch: cfg.requireRunSwitch !== false,
    }
    if (isChildSession(st?.agent)) return finish(st, { action: 'skip', reason: 'child_session', text: null }, t)
    if (!cfg.enableResume) return finish(st, { action: 'skip', reason: 'resume_disabled', text: null }, t)
    if (terminated) return finish(st, { action: 'skip', reason: 'terminated', text: null }, t)

    const ws = workspaceOf(agent)
    const rt = ws
      ? readRuntimeSnapshot({ workspace: ws, now: t, staleMaxMs: cfg.staleMaxMs })
      : { env: { known: false }, job: { active: false }, flag: { flagUserChat: false }, paused: { paused: false, at: null }, shutdown: { terminated: false }, errors: ['no_workspace'] }
    if (rt.shutdown?.terminated === true && !terminated) {
      terminated = true
      log('读到 runtime/zff-shutdown.json：本会话已终止，之后不再注入任何东西')
    }
    decideBase.terminated = terminated
    decideBase.env = rt.env
    decideBase.job = rt.job
    decideBase.flagUserChat = rt.flag?.flagUserChat === true

    // 暂停：文件标记 + （可选）从聊天里读"叫停/再发言"
    let paused = rt.paused?.paused === true
    if (cfg.autoPauseFromChat && ws) {
      try {
        const chat = opts.messages ? { ok: true, messages: opts.messages } : await readChat(t)
        if (chat.ok) {
          const vote = detectPauseVote({
            messages: chat.messages, now: t, windowMs: cfg.chatWindowMs,
            pauseRegex: cfg.pauseRegex, pausedAt: paused ? (rt.paused?.at ?? 0) : null,
          })
          if (vote.action === 'pause' && !paused) {
            setPaused({ workspace: ws, paused: true, by: vote.sender ?? 'chat', reason: vote.text, now: t })
            paused = true
            log(`玩家叫停（${vote.sender ?? '?'}：「${String(vote.text ?? '').slice(0, 40)}」）→ 暂停续跑`)
          } else if (vote.action === 'resume' && paused) {
            setPaused({ workspace: ws, paused: false, by: vote.sender ?? 'chat', reason: '玩家再发言', now: t })
            paused = false
            log(`玩家再发言（${vote.sender ?? '?'}）→ 解除暂停`)
          }
        }
      } catch (e) { pushError('读聊天判定暂停失败（按文件里的暂停状态继续）', e) }
    }
    decideBase.paused = paused

    // 先把**上一次注入**的结果结算掉（"有没有进展"），再决定这一次 —— 否则判据永远慢一拍：
    // 上一轮明明有产出，却因为计数还是旧值而误判成"空转"。
    const cur = eventCountOf(agent)
    if (st.eventsAtInject !== null && st.eventsAtInject !== undefined) {
      const progressed = cur === null ? true : cur > st.eventsAtInject
      settleStreaks(st, { action: st.lastInjectAction ?? 'skip', progressed })
    }
    decideBase.idleStreak = st.idleStreak ?? 0
    decideBase.selfStreak = st.selfStreak ?? 0
    decideBase.lowPower = st.lowPower === true

    // 2026-11-01 实测：点进对话的一瞬间被自动唤醒 —— 因为 tick 只看 idle 就注入。
    // 现在要求这个会话至少结束过一轮（玩家点过 ▶ 之后 AI 真的干过活），否则一律不动。
    if (st.turnEndSeen !== true) {
      return finish(st, { action: 'skip', reason: 'no_turn_yet', text: null }, t)
    }
    const d = decideResume(decideBase)
    if (!isInjectingAction(d.action)) return finish(st, d, t)

    const r = inject(agent, d.text, `ZFF MC：${d.action}`)
    diagnostics.injected++
    diagnostics.lastInject = { at: t, action: d.action, via: r.via, ok: r.ok }
    st.eventsAtInject = cur
    st.lastInjectAction = d.action
    st.lastInjectAt = t
    st.lastDecision = { ...d, at: t, via: r.via, ok: r.ok }
    st.turnEnds = (st.turnEnds ?? 0) + 1
    if (d.action === 'enter_low_power') st.lowPower = true
    log(`注入 ${d.action}（${d.reason}；via=${r.via}；idle=${st.idleStreak} self=${st.selfStreak} lowPower=${st.lowPower}）`)
    return { action: d.action, reason: d.reason, text: d.text, via: r.via }
  }

  const finish = (st, d, t) => {
    diagnostics.skipped++
    diagnostics.lastDecision = { ...d, at: t }
    if (st) {
      st.lastDecision = { ...d, at: t }
      // 同一个原因连续跳过时只记第一次（否则每 2 s 一行日志，把日志刷爆）
      if (st.lastSkipReason !== d.reason) {
        st.lastSkipReason = d.reason
        log(`跳过续跑：${d.reason}`)
      }
    } else {
      log(`跳过续跑：${d.reason}`)
    }
    return { action: d.action, reason: d.reason, text: d.text }
  }

  /* ── 轮询（替代不存在的 turn-end 钩子）────────────────────────────── */
  /**
   * 一次 tick：`running → 非 running` 的那一跳算"本轮结束"。
   * @param {any} st
   * @param {number} t
   * @returns {Promise<object|null>} 有决策就返回决策，否则 null
   */
  /**
   * Death is a hard failure boundary. The bridge cancels all jobs immediately; this watcher
   * turns the bridge's local "你失败了" system line into an injected agent notice. It runs on
   * a short timer as well as the normal tick so the model learns before the death screen has
   * finished respawning.
   */
  const checkDeathNotice = async (st, t = now()) => {
    if (!st?.agent || isChildSession(st.agent) || !isZffMode(st.agent)) return
    if (st.deathChecking) return
    st.deathChecking = true
    try {
      const chat = await readChat(t)
      if (!chat.ok) return
      const seen = Number(st.deathSeenAt || 0)
      const hit = [...(chat.messages || [])]
        .filter((m) => /你失败了/.test(String(m?.text ?? '')))
        .map((m) => ({ ...m, time: Number(m?.time ?? 0) }))
        .filter((m) => m.time > seen)
        .sort((a, b) => a.time - b.time)
        .pop()
      if (!hit) return
      st.deathSeenAt = hit.time
      const ws = workspaceOf(st.agent)
      try {
        if (ws) {
          st.run = writeRun(ws, 'idle', 'player_died', BOOT_ID, t, sessionIdOf(st.agent))
        }
      } catch { /* 尽力 */ }
      inject(st.agent,
        '[ZFF MC] 你失败了。你已死亡，所有正在运行的 job 已立刻停止。不要再调用移动/采集工具，先报告死亡原因和最后位置，等玩家指示。',
        '你失败了')
      log(`检测到死亡：已停止续跑并注入「你失败了」（${hit.time}）`)
    } catch (e) {
      pushError('死亡通知检查失败（忽略）', e)
    } finally {
      st.deathChecking = false
    }
  }

  const tick = async (st, t = now()) => {
    // 记住工作目录：没有会话时 CLI / runtime 也要知道往哪找
    const ws0 = workspaceOf(st?.agent)
    if (ws0) { activeWorkspace = ws0; writeLastWs(ws0) }
    try {
      if (terminated || !st?.agent) return null
      // 每轮先看客户端（CLI 心跳发现）；阻塞时下面的续跑会被刹车挡住
      if (isZffMode(st.agent)) {
        await refreshEnv(st, t)
        await checkDeathNotice(st, t)
        // M0：游戏进行中客户端被关掉 → 立刻切回 ▶（暂停），不留下"看起来在跑其实没客户端"的状态。
        const blockedKind = st.env?.blocked?.kind ?? null
        const LOST = new Set(['not_connected', 'multiple_instances', 'ambiguous_instance', 'instance_not_found', 'cli_error', 'cli_missing'])
        if ((st.run?.state ?? 'idle') === 'running' && LOST.has(String(blockedKind))) {
          try { writeRun(ws0, 'idle', 'client-lost', BOOT_ID, t, sessionIdOf(st.agent)) } catch { /* 尽力 */ }
          st.run = { state: 'idle', at: t, by: 'client-lost', reason: blockedKind }
          log(`客户端不可用（${blockedKind}）：运行开关已自动切回 ▶（暂停）`)
          inject(st.agent, '[ZFF MC] Minecraft 客户端不可用了（' + blockedKind + '），已自动暂停。重新开好游戏并进世界后，请让玩家再点「开始游戏」。', 'ZFF MC：客户端断开，已暂停')
        }
      }
      const status = statusOf(st.agent)
      if (status === 'running') { st.wasRunning = true; st.idleSince = 0; return null }
      if (status === null) return null          // 拿不到状态就别自作聪明
      if (st.wasRunning) {
        st.wasRunning = false
        st.idleSince = t
        return await handleTurnEnd(st, t)
      }
      return null
    } catch (e) {
      pushError('tick 失败（已吞，进程不受影响）', e)
      return null
    }
  }

  /* ── 提示词：装配 + 台账 ──────────────────────────────────────────── */
  /**
   * 装配本轮的提示词包。
   * @param {any} agent
   * @returns {{fp:string, text:string, sections:string[], skipped:string[], sources:object}}
   */
  const buildPromptBundle = (agent) => {
    const ws = workspaceOf(agent)
    const paths = promptPaths(agent)
    const bundle = readBundle({ dir: paths.dir, pkgRoot: paths.pkgRoot })
    const facts = {
      playerName: cfg.launcher?.playerName,
      server: cfg.launcher?.server,   // 账号/服务器只是"事实"，不再用于启动（启动器已移除）
      presetId: presetIdOf(agent),
      promptMode: paths.mode,
      promptModeLabel: paths.mode === 'completion' ? '通关游戏' : '服务器陪玩',
      completionKick: stateOf(agent)?.completionKick || null,
      workspace: ws,
      runtimeDir: ws ? runtimeDir(ws) : null,
      promptDir: paths.dir,
      manual: manualFact(),
      runSwitch: (stateOf(agent)?.run?.state ?? runStateOf(agent).state) === 'running' ? '⏸ 进行中（允许续跑）' : '▶ 已结束（不要续跑，玩家可以自由提问）',
      cli: cliPath(),
      cliEnv: envByAgent.get(agent)?.blocked
        ? '不可用：' + explainBlocked(envByAgent.get(agent).blocked)
        : 'ok',
      envBlocked: envByAgent.get(agent)?.blocked
        ? '不可用：' + explainBlocked(envByAgent.get(agent).blocked)
        : 'ok',
      instance: envByAgent.get(agent)?.instance
        ? 'port ' + envByAgent.get(agent).instance.port + '（' + (envByAgent.get(agent).instance.username || '?') + '，' + (envByAgent.get(agent).instance.inWorld ? '世界内' : '菜单') + '）'
        : null,
      clientOnly: cfg.clientOnly && cfg.forceHarnessTools !== true,
    }
    const composed = composePrompt({ bundle, facts })
    const fp = hashString(composed.text)
    return {
      fp,
      text: composed.text,
      sections: composed.sections,
      skipped: composed.skipped,
      sources: Object.fromEntries(PROMPT_SLOTS.map((s) => [s.slot, bundle[s.slot]?.source ?? 'missing'])),
    }
  }

  /**
   * `agent/pre-step` 的改写：把提示词 + 待投递提示行塞到本步消息**最前面**。
   * 🔴 这是 cordis waterfall：**必须交棒**（`next()`），且**无论成败都不能否决整条链**
   * （whale_craft 0.1.4 的事故：不交棒 → 宿主 `decision.kind` 崩 → 任意会话每轮都失败）。
   */
  const enterWithPrompts = (agent, decision) => {
    try {
      if (!decision || decision.kind !== 'enter') return decision
      if (isChildSession(agent)) return decision   // 子代理有自己的提示词与生命周期，别塞续跑文案
      if (isZffMode(agent)) {
        try {
          const hit = modeRequestOf(decision.messages)
          if (hit) activatePromptMode(agent, hit)
        } catch (e) { pushError('通关/陪玩触发检测失败', e) }
      }
      const msgs = []
      // ① 待投递的续跑/事件提示行（steer 不可用时的降落伞）
      if (pendingNotices.length) {
        for (const n of pendingNotices.splice(0, pendingNotices.length)) {
          msgs.push(makeNoticeMessage({ text: n.text, summary: n.summary }))
        }
      }
      // ①.5 session memory：插件管理，按 session 存文本文件；内容变化才重投。
      if (!terminated && isZffMode(agent)) {
        try {
          const ws = workspaceOf(agent) || cfg.workspaceDir || process.cwd()
          const mem = new SessionMemory({ workspace: ws, sessionId: sessionIdOf(agent) || 'default' })
          if (mem.hasFile()) {
            const got = mem.read()
            const fp = hashString(got.content)
            const l = promptLedgerOf(agent)
            if (l.memoryFp !== fp && got.meaningful) {
              msgs.push(makeNoticeMessage({ text: `Instructions from: session memory\n\n${got.content.slice(0, 16_384)}`, summary: 'ZFF session memory' }))
              l.memoryFp = fp
            }
          } else {
            mem.ensure()
          }
        } catch (e) { pushError('session memory 读取失败', e) }
      }
      // ② 提示词三件套（每种模式/每次改动只投一次）
      if (!terminated && isZffMode(agent)) {
        const built = buildPromptBundle(agent)
        const ledger = promptLedgerOf(agent)
        if (ledger.fp !== built.fp || !ledger.delivered) {
          const paths = promptPaths(agent)
          const truncNote = PROMPT_SLOTS
            .filter((s) => readSlot({ slot: s.slot, dir: paths.dir, pkgRoot: paths.pkgRoot }).truncated === true)
            .map((s) => s.slot)
          const head = paths.mode === 'completion'
            ? 'Instructions from: zff-mc/prompts/completion/{rules,tools,persona}.md'
            : 'Instructions from: zff-mc/prompts/{rules,tools,persona}.md'
          const note = truncNote.length ? `\n\n（提示：这些槽位超过 64 KB 已被截断：${truncNote.join(', ')}）` : ''
          msgs.push(makeNoticeMessage({
            text: `${head}\n\n${built.text}${note}`,
            summary: paths.mode === 'completion' ? 'ZFF MC 通关提示词（A/B/C）' : 'ZFF MC 提示词（A 工具 / B 规则 / C 角色）',
          }))
          ledger.fp = built.fp
          ledger.delivered = true
          ledger.sources = built.sources
          ledger.sections = built.sections
          ledger.skipped = built.skipped
          log(`提示词已注入本步消息（${built.sections.join(' → ')}${built.skipped.length ? `；跳过空段：${built.skipped.join(',')}` : ''}）`)
        }
      } else if (!isZffMode(agent)) {
        promptLedger.delete(agent)     // 切出模式 ⇒ 下次进来重投
      }
      if (!msgs.length) return decision
      const rest = (decision.messages ?? []).filter((m) => !isOurNotice(m))
      return { ...decision, messages: [...msgs, ...rest] }
    } catch (e) {
      pushError('pre-step 提示词注入失败（不打断本轮，按原样继续）', e)
      return decision
    }
  }

  const promptLedgerOf = (agent) => {
    let l = promptLedger.get(agent)
    if (!l) { l = { fp: null, delivered: false, sources: {}, sections: [], skipped: [] }; promptLedger.set(agent, l) }
    return l
  }

  /** Text of a DSH user message; content may be a string or content-block array. */
  const messageText = (m) => {
    const c = m?.content
    if (typeof c === 'string') return c
    if (Array.isArray(c)) return c.map((x) => (typeof x === 'string' ? x : String(x?.text ?? ''))).join(' ')
    return String(c?.text ?? '')
  }
  const isUserMessage = (m) => m?.role === 'user' && String(m?.source?.kind ?? '') !== SOURCE_KIND
  const modeRequestOf = (messages) => {
    const users = (Array.isArray(messages) ? messages : []).filter(isUserMessage)
    const last = users[users.length - 1]
    if (!last) return null
    const text = messageText(last)
    const mode = /通关游戏/.test(text) ? 'completion' : (/服务器陪玩|陪玩模式/.test(text) ? 'server' : null)
    if (!mode) return null
    const key = String(last.id ?? last.messageId ?? hashString(`${mode}\n${text}`))
    return { mode, key, text }
  }
  const activatePromptMode = (agent, hit, t = now()) => {
    const st = stateOf(agent)
    if (!st || st.lastModeKey === hit.key) return
    st.lastModeKey = hit.key
    st.promptMode = hit.mode
    st.completionKick = hit.mode === 'completion'
      ? '玩家已在对话中输入「通关游戏」。这是正式的通关任务：先连上 client，按通关路线从当前进度继续，不要停在请示/汇报。'
      : null
    st.completionRequested = hit.mode === 'completion'
    st.idleStreak = 0
    st.selfStreak = 0
    st.lowPower = false
    promptLedger.delete(agent)   // 立即重投对应模式的 A/B/C
    if (hit.mode === 'completion') {
      try {
        const ws = workspaceOf(agent)
        if (ws) {
          const w = writeRun(ws, 'running', 'chat:通关游戏', BOOT_ID, t, sessionIdOf(agent))
          st.run = w
          setPaused({ workspace: ws, paused: false, by: 'chat:通关游戏', reason: hit.text, now: t })
        }
      } catch (e) { pushError('通关触发写 run 失败（继续执行）', e) }
    }
    log(`对话触发：${hit.mode === 'completion' ? '通关游戏' : '服务器陪玩'}（${String(hit.text).slice(0, 40)}）`)
  }

  const isOurNotice = (m) => String(m?.source?.kind ?? '') === SOURCE_KIND

  /* ── 工具策略（可见性 + guard 硬拒）────────────────────────────────── */
  const toolAllowedInMode = (toolName, argentAgent) => {
    const n = String(toolName ?? '')
    if (!n) return false
    if (n.startsWith(cfg.toolPrefix)) {
      // 原生游戏工具只在 Harness 模式或非 clientOnly 部署里放行；默认 CLI 模式即使
      // 已经被运行时注册，也不让模型看到第二套入口。
      if (cfg.clientOnly && !cfg.forceHarnessTools) return false
      // ▶（idle）= 结束游戏：只读工具放行（玩家仍能问"我在哪里"），会改变世界的全部拒绝。
      // 这就是"⏸ 按一下变 ▶ = 结束游戏"的硬约束。
      if (cfg.requireRunSwitch === false) return true
      if (runStateOf(argentAgent).state === 'running') return true
      const short = n.slice(cfg.toolPrefix.length)
      return READONLY_GAME_TOOLS.includes(short)
    }
    if (n.startsWith('zff_')) return true
    if (n === 'cli') return cfg.forceHarnessTools !== true
    if (ALLOWED_HOST_TOOLS.includes(n)) return true
    return cfg.allowOtherTools.includes(n)
  }

  /** 取 scoped tools（restrict 必须用 session scope 的服务，否则宿主拒绝） */
  const scopedTools = (agent) => {
    const candidates = [
      () => service('tools'),
      () => agent?.ctx?.get?.('tools'),
      () => agent?.ctx?.tools,
    ]
    for (const pick of candidates) {
      try {
        const t = pick()
        if (t && typeof t.restrict === 'function') return t
      } catch { /* 该 scope 没 inject 时属性访问会抛 */ }
    }
    return null
  }

  /**
   * 数一下本会话**实际注册**的游戏工具（zff__*）。
   * 宿主没有公开的 list API，所以这里挨个试常见的形状；拿不到就返回 null（**不猜**）。
   * Ph7.2 用它实现：缺工具时把开关置回 ▶ 并提示玩家重启 DSH。
   */
  const countGameTools = (agent) => {
    const t = scopedTools(agent)
    if (!t) return null
    for (const key of ['list', 'names', 'all', 'tools']) {
      try {
        const v = t[key]
        const arr = typeof v === 'function' ? v.call(t) : v
        if (Array.isArray(arr)) {
          return arr.filter((x) => String(x?.name ?? x).startsWith(cfg.toolPrefix)).length
        }
      } catch { /* 换下一种形状 */ }
    }
    return null
  }
  /**
   * 按现场判据套工具策略。ZFF MC Mode：隐藏一堆宿主工具（逐个试，宿主对不认识的工具名会抛错）；
   * 其它模式：释放限制（`restrict` 是"黏"的，不撤销会一直留着）。
   */
  const applyToolPolicy = (agent) => {
    if (!agent?.ctx) return
    const kind = isZffMode(agent) ? (cfg.forceHarnessTools ? 'zff-harness' : 'zff') : 'other'
    if (policyKind.get(agent) === kind) return
    const prev = restrictByAgent.get(agent)
    if (prev) {
      restrictByAgent.delete(agent)
      restrictReleases.delete(prev)
      try { prev() } catch (e) { pushError('撤销上一轮工具限制失败（guard 仍会兜底）', e) }
    }
    policyKind.set(agent, kind)
    const tools = scopedTools(agent)
    if (!tools) { log('拿不到 scoped tools，跳过可见性限制（guard 仍会硬拒）'); return }
    if (kind === 'other') return
    const disposers = []
    let denied = 0
    const hide = cfg.forceHarnessTools ? [...HIDE_HOST_TOOLS, 'cli'] : HIDE_HOST_TOOLS
    for (const n of hide) {
      try {
        const d = tools.restrict({ deny: [n] })
        if (typeof d === 'function') disposers.push(d)
        denied++
      } catch { /* 本部署没有这个工具名 → 跳过（宿主对未知名字抛错） */ }
    }
    if (disposers.length) {
      const release = () => { for (const d of disposers.splice(0)) { try { d() } catch { /* 尽力 */ } } }
      restrictByAgent.set(agent, release)
      restrictReleases.add(release)
      log(`已隐藏 ${denied} 个宿主工具（ZFF MC Mode；其余靠 guard 硬拒）`)
    }
  }

  /* ── 工具：注册 ───────────────────────────────────────────────────── */
  const pickAgent = (exec) => {
    const a = exec?.agent
    if (a && typeof a === 'object') return a
    // 没有 exec.agent（比如从设置页/HTTP 来的调用）：拿最近活跃的那个
    let newest = null
    for (const st of agents.values()) if (!newest || (st.seenAt ?? 0) > (newest.seenAt ?? 0)) newest = st
    return newest?.agent ?? null
  }

  /** P7-6：HTTP 层按会话 id 取 agent；子代理/另一个会话不会再把 ▶ 状态读串。 */
  const agentById = (id) => {
    const key = id == null ? '' : String(id).trim()
    if (!key) return null
    return agents.get(key)?.agent ?? null
  }
  const agentFromRequest = (req, url, body) => {
    const explicit = url?.searchParams?.get?.('session') || body?.sessionId || null
    if (!explicit) return null
    const found = agentById(explicit)
    if (found) return found
    // The settings UI can issue the request before this plugin has observed the agent
    // object. Bind the request to the page's own session instead of picking another
    // (possibly standard) agent and writing its sessionId into zff-run.json.
    return {
      id: String(explicit),
      status: 'idle',
      zffMode: true,
      session: { id: String(explicit), header: { cwd: cfg.workspaceDir || process.cwd() }, snapshotEvents: () => [] },
    }
  }

  const tools = {
    cli: makeTool({
      name: 'cli',
      description: 'CLI-only 入口：像 Python REPL 一样执行一条游戏工具命令。游戏工具立即返回 state（属性-数字二元组）、唯一 inventory、工具自己的 result 和 jobId/jobState，不等待、不设 timeout；用 `query_job_status jobId=...` 轮询。控制命令仍返回连接摘要。',
      parameters: {
        command: { type: 'string', required: true },
      },
      render: (args, v) => JSON.stringify(v),
      execute: async (args, exec) => {
        let command = String(args?.command ?? '').trim()
        if (command.startsWith('>>>')) command = command.slice(3).trim()
        const tokens = command.match(/"[^"]*"|'[^']*'|\S+/g) || []
        const unquote = (s) => s.replace(/^['"]|['"]$/g, '')
        const verb = String(tokens[0] || '').toLowerCase()
        const ws = workspaceOf(exec?.agent) || cfg.workspaceDir || process.cwd()
        // `cli` is the only game entry in this plugin, so the old guard's
        // `if (n === 'cli') return true` bypassed requireRunSwitch. Gate it here:
        // before the player presses ▶, only client-control/status commands are allowed.
        const CLI_IDLE_ALLOWED = new Set([
          'status', 'instances', 'serve', 'stop_client', 'connect', 'disconnect', 'tools', 'game', 'tasks',
          'query_job_status', 'job_status', 'component_preview', 'container_preview',
        ])
        if (cfg.requireRunSwitch !== false && verb && !CLI_IDLE_ALLOWED.has(verb)) {
          let runState = 'idle'
          try { runState = runStateOf(exec?.agent).state } catch { /* treat as idle */ }
          if (runState !== 'running') {
            return buildCliView({
              ok: false, tool: verb, error: 'not_started',
              message: '玩家还没有点「开始游戏」（▶）。先点开始，再操作游戏。',
            })
          }
        }
        if (verb === 'stop_client') {
          if (embeddedClient?.child) {
            try { embeddedClient.child.kill?.() } catch { /* ignore */ }
            embeddedClient = null
          }
          return buildCliView({ ok: true, tool: verb })
        }
        if (verb === 'serve') {
          try {
            const started = await ensureClientApi(ws)
            const status = await started.api.status()
            return buildCliView({ ok: true, tool: verb, connection: status })
          } catch (e) {
            return buildCliView({ ok: false, tool: verb, error: e?.code || 'cli_error', message: String(e?.message || e) })
          }
        }
        const { api } = await ensureClientApi(ws)
        const readState = async () => {
          try {
            const state = await api.call('get_state', { compact: true, __internal: true })
            // compact get_state aggregates inventory by item type; the slot-indexed view
            // comes from inventory_slots. Add it once at the source so the CLI can keep
            // exactly one inventory with real indices.
            try {
              const inv = await api.call('inventory_slots', { __internal: true })
              const slots = inv?.slots || inv?.result?.slots
              if (Array.isArray(slots)) {
                state.player = state.player && typeof state.player === 'object' ? state.player : {}
                state.player.inventory = state.player.inventory && typeof state.player.inventory === 'object'
                  ? state.player.inventory
                  : {}
                state.player.inventory.slots = slots
              }
            } catch { /* inventory_slots is best-effort */ }
            return state
          } catch { return null }
        }
        const jobStateOf = (v) => v?.result?.state || v?.job?.state || v?.state || null
        const jobErrorOf = (v) => v?.result?.error || v?.job?.error || v?.error || null
        const jobMessageOf = (v) => v?.result?.message || v?.job?.message || v?.message || null
        const slotsOf = (v) => {
          const c = v?.result && typeof v.result === 'object' ? v.result : v
          return Array.isArray(c?.slots) ? c.slots : []
        }
        if (verb === 'look_at') {
          const nums = tokens.slice(1).map((t) => Number(unquote(t))).filter((n) => Number.isFinite(n))
          if (nums.length < 3) {
            return buildPlayerView({
              ok: false, tool: verb, playerState: await readState(),
              error: 'missing_target', message: '用法：look_at x y z',
            })
          }
          try {
            const rt = await ensureRuntime(ws)
            const raw = await rt.store.rpc('look_at', { x: nums[0], y: nums[1], z: nums[2] }, 2)
            return buildPlayerView({
              ok: true, tool: verb, raw, playerState: await readState(), freshPlayerOnly: true,
            })
          } catch (e) {
            return buildPlayerView({
              ok: false, tool: verb, playerState: await readState(),
              error: e?.code || 'look_at_failed', message: e?.message || String(e),
            })
          }
        }
        if (verb === 'scan_eye') {
          const nums = tokens.slice(1).map((t) => Number(unquote(t))).filter((n) => Number.isFinite(n))
          if (nums.length < 3) {
            return buildPlayerView({
              ok: false, tool: verb, playerState: await readState(),
              error: 'missing_target', message: '用法：scan_eye x y z',
            })
          }
          try {
            const rt = await ensureRuntime(ws)
            const raw = await rt.store.rpc('scan_eye', { x: nums[0], y: nums[1], z: nums[2] }, 3)
            return buildPlayerView({
              ok: true, tool: verb, raw, playerState: await readState(), freshPlayerOnly: true,
            })
          } catch (e) {
            return buildPlayerView({
              ok: false, tool: verb, playerState: await readState(),
              error: e?.code || 'scan_eye_failed', message: e?.message || String(e),
            })
          }
        }
        if (verb === 'drop_item') {
          const stateNow = await readState()
          const p = stateNow?.player
          if (!p) {
            return buildPlayerView({ ok: false, tool: verb, playerState: stateNow, error: 'not_loaded', message: 'player unavailable' })
          }
          const coord = (token, base) => {
            if (token === undefined || token === '~') return base
            if (/^~/.test(token)) return base + (Number(token.slice(1)) || 0)
            const n = Number(token)
            return Number.isFinite(n) ? n : base
          }
          const target = [
            coord(tokens[1], p.x),
            coord(tokens[2], p.y),
            coord(tokens[3], p.z),
          ]
          const slotArg = tokens.slice(1).find((t) => /^slot=/i.test(unquote(t)))
          const slot = slotArg ? Number(unquote(String(slotArg).split('=').slice(1).join('='))) : -1
          try {
            const rt = await ensureRuntime(ws)
            const job = await rt.store.rpc('drop_item', {
              x: target[0], y: target[1], z: target[2],
              slot: Number.isInteger(slot) ? slot : -1,
            }, 2)
            const jobId = job?.jobId || job?.result?.jobId
            if (!jobId) throw new Error('drop_item returned no job')
            let status = job
            for (let i = 0; i < 240; i++) {
              const st = status?.state || status?.result?.state
              if (['done', 'failed', 'cancelled'].includes(st)) break
              await new Promise((r) => setTimeout(r, 250))
              status = await rt.store.rpc('job_status', { jobId }, 2)
            }
            const st = status?.state || status?.result?.state || 'unknown'
            const raw = status?.result || status?.job?.result || status
            return buildPlayerView({
              ok: st === 'done', tool: verb, raw, playerState: await readState(),
              freshPlayerOnly: true, jobId,
              jobState: st,
              error: st === 'done' ? null : status?.error || null,
              message: st === 'done' ? null : status?.message || null,
            })
          } catch (e) {
            return buildPlayerView({
              ok: false, tool: verb, playerState: await readState(),
              error: e?.code || 'drop_item_failed', message: e?.message || String(e),
            })
          }
        }
        if (verb === 'component_preview' || verb === 'container_preview') {
          const idxArg = tokens.slice(1).find((t) => /^index=/i.test(unquote(t)))
          const scopeArg = tokens.slice(1).find((t) => /^scope=/i.test(unquote(t)))
          const rawIndex = idxArg ? unquote(String(idxArg).split('=').slice(1).join('=')) : (tokens[1] ? unquote(tokens[1]) : '')
          const index = Number(rawIndex)
          const wantedScope = scopeArg ? unquote(String(scopeArg).split('=').slice(1).join('=')) : null
          const stateNow = await readState()
          if (rawIndex === '' || !Number.isInteger(index) || index < 0) {
            return buildPlayerView({
              ok: false, tool: verb, playerState: stateNow,
              error: 'missing_index', message: '用法：component_preview index=<slot> [scope=player|container]',
            })
          }
          if (wantedScope !== 'container') {
            try {
              const rt = await ensureRuntime(ws)
              const raw = await rt.store.rpc('component_preview', { index }, 2)
              return buildPlayerView({ ok: true, tool: verb, raw, playerState: stateNow, freshPlayerOnly: true })
            } catch (e) {
              // Older/fake bridge: fall back to the slot detail below.
            }
          }
          let scope = wantedScope
          let slot = null
          let detail = null
          const findIn = (slots, player) => slots.find((s) => Number(player ? (s.invSlot ?? s.index) : (s.index ?? s.invSlot)) === index)
          if (scope !== 'player') {
            try {
              const opened = await api.call('container_read', { __internal: true })
              slot = findIn(slotsOf(opened), false)
              if (slot) scope = 'container'
            } catch { /* no container open */ }
          }
          if (!slot && scope !== 'container') {
            slot = findIn(stateNow?.player?.inventory?.slots || [], true)
            if (slot) scope = 'player'
            // get_state's hotbar entries still carry full item metadata even when
            // inventory_slots only emits index/id/count/durability.
            if (scope === 'player' && index < 9 && Array.isArray(stateNow?.player?.inventory?.hotbar)) {
              detail = stateNow.player.inventory.hotbar[index] || null
            }
          }
          if (!slot && !detail) {
            return buildPlayerView({
              ok: false, tool: verb, playerState: stateNow,
              error: 'slot_not_found', message: `slot ${index} not found in ${wantedScope || 'container/player'}`,
            })
          }
          const item = detail || (slot.item && typeof slot.item === 'object' ? slot.item : slot)
          const preview = {
            index,
            scope: scope || 'player',
            id: String(item.id ?? 'minecraft:air'),
            count: Number(item.count) || 0,
          }
          for (const k of ['name', 'maxStackSize', 'damage', 'maxDamage', 'hasComponents', 'componentPreview']) {
            if (item[k] !== undefined) preview[k] = item[k]
          }
          const maxDamage = Number(item.maxDamage) || 0
          if (maxDamage > 0) preview.durability = Number(item.durability ?? item.remaining ?? (maxDamage - (Number(item.damage) || 0)))
          return buildPlayerView({
            ok: true, tool: verb, raw: preview, playerState: stateNow, freshPlayerOnly: true,
          })
        }
        if (verb === 'query_job_status' || verb === 'job_status') {
          const jobArg = tokens.slice(1).find((t) => /^(jobId|job_id)=/i.test(unquote(t)))
          const jobId = jobArg ? unquote(String(jobArg).split('=').slice(1).join('=')) : unquote(tokens[1] || '')
          if (!jobId) {
            return buildPlayerView({
              ok: false, tool: verb, playerState: await readState(),
              error: 'missing_job_id', message: '用法：query_job_status jobId=<jobId>',
            })
          }
          try {
            const job = await api.call('job_status', { jobId, __internal: true })
            const state = jobStateOf(job) || 'unknown'
            return buildPlayerView({
              ok: !['failed', 'cancelled'].includes(state),
              tool: verb,
              raw: job,
              playerState: await readState(),
              freshPlayerOnly: true,
              jobId, jobState: state,
              error: jobErrorOf(job),
              message: jobMessageOf(job),
            })
          } catch (e) {
            return buildPlayerView({
              ok: false, tool: verb, playerState: await readState(),
              jobId, error: e?.code || 'cli_error', message: String(e?.message || e),
            })
          }
        }
        // A few client-control verbs are not game tools; keep them so `>>> status` works.
        if (['status', 'instances', 'connect', 'disconnect', 'tools', 'observe', 'tasks', 'game'].includes(verb)) {
          try {
            if (verb === 'instances') {
              const list = await api.instances()
              return buildCliView({
                ok: true, tool: verb,
                instances: Array.isArray(list?.instances) ? list.instances.filter((i) => i && i.live) : [],
                infoTxt: list?.infoTxt,
              })
            }
            const result = verb === 'connect'
              ? await api.connect(unquote(tokens[1] || ''))
              : verb === 'disconnect' ? await api.disconnect()
                : verb === 'tools' ? await api.tools()
                  : verb === 'observe' ? await readState()
                    : verb === 'tasks' ? await api.tasks()
                      : verb === 'game' ? await api.game()
                        : await api.status()
            // `observe` is a full perception payload; never return it. Replace with state.
            const playerState = verb === 'tools' || verb === 'game' ? null : await readState()
            return buildCliView({
              ok: true, tool: verb, raw: verb === 'observe' ? null : result,
              playerState, connection: result,
            })
          } catch (e) {
            return buildCliView({ ok: false, tool: verb, error: e?.code || 'cli_error', message: String(e?.message || e) })
          }
        }
        const invocation = parseToolInvocation(tokens.map(unquote))
        // No tool-call timeout: the LLM polls query_job_status for long jobs.
        delete invocation.args.timeoutSeconds
        delete invocation.args.wait
        let result
        try {
          result = await api.call(invocation.tool, invocation.args)
        } catch (e) {
          return buildPlayerView({ ok: false, tool: invocation.tool, error: e?.code || 'cli_error', message: String(e?.message || e) })
        }
        const jobId = result?.jobId || result?.result?.value?.jobId || result?.result?.jobId
        const playerState = await readState()
        return buildPlayerView({
          ok: result?.ok !== false,
          tool: invocation.tool,
          raw: result,
          playerState,
          freshPlayerOnly: invocation.tool !== 'get_state',
          ...(jobId ? { jobId, jobState: jobStateOf(result) || 'queued' } : {}),
          error: result?.error || result?.result?.error || null,
          message: result?.message || result?.result?.message || null,
        })
      },
    }),
    zff_client: makeTool({
      name: 'zff_client',
      description: '集成 ZFF client：status/instances/connect/tools/call/observe/game/launch/stop/stop_client/wait/task/mods/packages/install/serve。没有运行中的 client 时可用 action:"serve" 启动插件内置 client。',
      parameters: {
        action: { type: 'string', required: true, enum: ['status', 'instances', 'connect', 'tools', 'call', 'observe', 'game', 'launch', 'stop', 'stop_client', 'wait', 'task', 'mods', 'packages', 'install', 'serve'] },
        name: { type: 'string', required: false },
        args: { type: 'object', required: false },
      },
      timeoutMs: 180_000,
      execute: async (args, exec) => {
        try {
          const a = args || {}
          const ws = workspaceOf(pickAgent(exec)) || cfg.workspaceDir || process.cwd()
          if (a.action === 'serve') {
            const started = await startEmbeddedClient(ws)
            return { ok: true, ...started, home: started.home }
          }
          if (a.action === 'stop_client') {
            if (embeddedClient?.child) {
              try { embeddedClient.child.kill?.() } catch { /* ignore */ }
              embeddedClient = null
            }
            return { ok: true, stopped: true }
          }
          const { api, home, started } = await ensureClientApi(ws)
          let value
          switch (a.action) {
            case 'status': value = await api.status(); break
            case 'instances': value = await api.instances(); break
            case 'connect': value = await api.connect(a.name || null); break
            case 'tools': value = await api.tools(); break
            case 'call': value = await api.call(a.name, a.args || {}); break
            case 'observe': value = await api.observe(); break
            case 'game': value = await api.game(); break
            case 'launch': value = await api.launchGame(a.args || {}); break
            case 'stop': value = await api.stopGame(); break
            case 'wait': value = await api.waitEvent(a.args || {}); break
            case 'task': value = await api.task(a.name); break
            case 'mods': value = await api.mods(); break
            case 'packages': value = await api.packages(); break
            case 'install': value = await api.installPackage(a.name); break
            default: return { ok: false, error: 'unknown_action', action: a.action }
          }
          return { ...(value && typeof value === 'object' ? value : { value }), client: { home, started } }
        } catch (e) {
          return { ok: false, error: e.code || 'client_error', message: e.message }
        }
      },
    }),

    zff_shutdown: makeTool({
      name: 'zff_shutdown',
      description: '【管理员下线】玩家（必须是配置里的 adminPlayers 之一）要求你下线时调用。\n'
        + '插件会用**只读的 chat_history** 复核最近 60 s 内说话的玩家在不在 adminPlayers 里：\n'
        + '· 不在 → 返回 {ok:false, error:"not_admin"}，**什么都不会发生**；\n'
        + '· 在   → 返回 {ok:true, action:"disconnect_then_kill"} 并写 runtime/zff-shutdown.json（terminated=true），'
        + '之后插件不再续跑，并尽力让客户端断开。\n'
        + '⚠️ 这是不可撤销的动作，只在玩家明确说"下线 / 关掉 / 退出"时用。',
      parameters: {
        reason: { type: 'string', description: '为什么下线（会写进 runtime/zff-shutdown.json，便于复盘）' },
      },
      timeoutMs: 20_000,
      render: (args, v) => (v?.ok
        ? `✅ 已记录下线请求（授权人：${v.by}；动作：${v.action}）→ ${v.file}\n现在停止一切续跑；客户端断连已尽力执行。`
        : `❌ 拒绝下线：${v?.error}${v?.detail ? `（${v.detail}）` : ''}`),
      execute: async (args, exec) => {
        const agent = pickAgent(exec)
        const ws = workspaceOf(agent)
        const t = now()
        const r = await verifyAdminAndMark({
          workspace: ws,
          admins: cfg.adminPlayers,
          now: t,
          reason: args?.reason ? String(args.reason) : null,
          windowMs: cfg.chatWindowMs,
          fetchImpl,
          readChat: async (limit) => {
            if (typeof readChatImpl === 'function') return await readChatImpl(limit)
            if (cfg.clientOnly) {
              const { api } = await ensureClientApi(ws)
              const r = await api.call('chat_history', { limit, __internal: true })
              return normalizeChatMessages(r?.result ?? r)
            }
            const rt = await ensureRuntime(ws)
            return await rt.readChatHistory(limit)
          },
        })
        if (!r.ok) {
          log(`拒绝 zff_shutdown：${r.error}（${r.detail ?? ''}）`)
          return { ok: false, error: r.error, detail: r.detail ?? null, action: null, admins: cfg.adminPlayers }
        }
        terminated = true
        for (const st of agents.values()) { st.wasRunning = false; st.lastInjectAt = 0 }
        // M0：旧后台 侧不再执行下线，插件自己尽力断开客户端（不杀进程，杀进程仍走 zff_kill_client）。
        try {
          if (cfg.clientOnly) {
            const { api } = await ensureClientApi(ws)
            await api.call('disconnect', {})
          } else {
            const rt = await ensureRuntime(ws)
            await rt.store.rpc('disconnect', {}, 10)
          }
        } catch (e) { log('zff_shutdown：disconnect 失败（已吞）：' + (e?.message ?? e)) }
        log(`管理员下线已授权：by=${r.by} reason=${args?.reason ?? ''} → ${r.file}`)
        return { ok: true, action: r.action, by: r.by, at: r.at, file: r.file, terminated: true }
      },
    }),

    zff_pause: makeTool({
      name: 'zff_pause',
      description: '【暂停/恢复续跑】玩家说"停/别动/休息/别干了"时置 paused=true；玩家再开口时置 false。\n'
        + '写 `runtime/zff-paused.json`。插件自己也会从聊天里读（配置 autoPauseFromChat）。',
      parameters: {
        paused: { type: 'boolean', required: true, description: 'true=暂停续跑，false=恢复' },
        reason: { type: 'string', description: '原因（写进文件，便于复盘）' },
      },
      timeoutMs: 5000,
      render: (args, v) => (v?.ok ? `已${v.paused ? '暂停' : '恢复'}续跑 → ${v.file}` : `❌ ${v?.error}`),
      execute: async (args, exec) => {
        const agent = pickAgent(exec)
        const ws = workspaceOf(agent)
        if (!ws) return { ok: false, error: 'no_workspace' }
        const w = setPaused({ workspace: ws, paused: args?.paused === true, by: 'agent', reason: args?.reason ?? null, now: now() })
        log(`zff_pause：paused=${args?.paused === true}（${args?.reason ?? ''}）`)
        return { ok: true, paused: args?.paused === true, file: w.file }
      },
    }),

    zff_status: makeTool({
      name: 'zff_status',
      description: '【状态】看这个会话的 ZFF MC 状态：模式、是否终止/暂停、续跑计数、最近一次决策、提示词来源。排查"为什么不动"时先看它。',
      parameters: {},
      timeoutMs: 5000,
      render: (args, v) => JSON.stringify(v, null, 2),
      execute: async (args, exec) => {
        const agent = pickAgent(exec)
        const st = agent ? stateOf(agent) : null
        const ws = workspaceOf(agent)
        const rt = ws ? readRuntimeSnapshot({ workspace: ws, now: now(), staleMaxMs: cfg.staleMaxMs }) : null
        const built = agent && isZffMode(agent) ? buildPromptBundle(agent) : null
        return {
          ok: true,
          plugin: name,
          version: PLUGIN_VERSION,
          presetId: agent ? presetIdOf(agent) : null,
          modePresets: cfg.modePresets,
          isZffMode: agent ? isZffMode(agent) : false,
          terminated,
          paused: rt?.paused ?? null,
          resume: st ? {
            idleStreak: st.idleStreak, selfStreak: st.selfStreak, lowPower: st.lowPower === true,
            lastInjectAt: st.lastInjectAt || null, turnEnds: st.turnEnds ?? 0,
            level: streakLevel(st, cfg), lastDecision: st.lastDecision ?? null,
          } : null,
          runtime: rt ? { env: rt.env, job: rt.job, flag: rt.flag, shutdown: rt.shutdown, dir: rt.dir } : null,
          // 本会话实际注册了多少游戏工具（null = 宿主没暴露，未知）
          gameTools: agent && (!cfg.clientOnly || cfg.forceHarnessTools) ? countGameTools(agent) : null,
          clientOnly: cfg.clientOnly,
          forceHarnessTools: cfg.forceHarnessTools === true,
          nativeTools: nativeToolsRegistered,
          // ▶/⏸ 运行开关（玩家是否点了「开始游戏」）
          run: (() => {
            const r = agent ? runStateOf(agent) : { state: 'idle', at: 0, by: null }
            return { state: r.state, at: r.at, by: r.by ?? null, label: r.state === 'running' ? '⏸ 进行中（会续跑）' : '▶ 已结束（不续跑）' }
          })(),
          // M0：客户端发现来自 zff-mc clients（core 等价实现）+ 选中的实例 + 阻塞原因
          env: st?.env ? (() => {
            const raw = st.env.server
            // `server` can be the in-process runtime object (methods/closures); status must
            // return plain JSON or the host rejects the whole tool result.
            const server = raw && typeof raw === 'object'
              ? {
                  kind: raw.kind ?? 'cli',
                  ok: raw.ok ?? true,
                  runtimeVersion: raw.runtimeVersion ?? null,
                  tools: raw.tools ?? null,
                  workspace: raw.workspace ?? null,
                  cli: raw.cli ?? null,
                }
              : (raw ?? null)
            return {
              workspace: st.env.workspace,
              cli: server,
              server,
              instance: st.env.instance ? {
                port: st.env.instance.port,
                username: st.env.instance.username,
                gameDir: st.env.instance.gameDir,
                inWorld: st.env.instance.inWorld,
                account: st.env.instance.account,
              } : null,
              blocked: st.env.blocked ?? null,
              blockedText: st.env.blocked ? explainBlocked(st.env.blocked) : null,
              source: st.env.source ?? null,
              checkedAt: st.env.checkedAt ?? st.env.at ?? null,
            }
          })() : null,
          promptMode: agent ? promptPaths(agent).mode : null,
          prompts: (() => {
            const paths = agent ? promptPaths(agent) : { dir: promptDir, pkgRoot: defaultsRoot }
            return {
              dir: paths.dir,
              mode: paths.mode || null,
              files: Object.fromEntries(PROMPT_SLOTS.map((s) => {
                const r = readSlot({ slot: s.slot, dir: paths.dir, pkgRoot: paths.pkgRoot })
                return [s.slot, { source: r.source, bytes: r.bytes, blank: isBlankPrompt(r.text) }]
              })),
            }
          })(),
          promptSections: built ? built.sections : null,
          diagnostics: { ...diagnostics, errors: diagnostics.errors.slice(-10) },
        }
      },
    }),

    zff_usage: makeTool({
      name: 'zff_usage',
      description: '【工具统计】查看每个游戏工具的累计调用次数（按次数降序）。数据由工具核心写入 workspace/runtime/tool-usage.json；CLI 与插件共用同一份。',
      parameters: {
        limit: { type: 'integer', description: '最多返回多少个工具（1-1000，默认 100）' },
      },
      timeoutMs: 10000,
      render: (args, v) => {
        if (v?.ok === false) return `❌ ${v.error ?? 'usage_unavailable'}`
        const rows = Array.isArray(v?.counts) ? v.counts : []
        return [`工具调用统计：总计 ${v?.totalCalls ?? 0} 次，${v?.uniqueTools ?? rows.length} 个工具`, ...rows.map((r) => `${String(r.name).padEnd(28)} ${r.count}`)].join('\n')
      },
      execute: async (args, exec) => {
        const agent = pickAgent(exec)
        return toolUsageSnapshot(workspaceOf(agent) || activeWorkspace || cfg.workspaceDir, Number(args?.limit) || 100)
      },
    }),

    zff_env: makeTool({
      name: 'zff_env',
      description: '【环境】重新检查 Minecraft 客户端（zff-mc clients）与工具核心，并按配置的离线账号选实例。\n'
        + '玩家刚开好游戏、或工具报 not_connected 之后，调它一次就能刷新状态；返回 ok=false 时把 reason 原样告诉玩家。',
      parameters: {},
      timeoutMs: 30000,
      render: (args, v) => (v?.ok
        ? `✅ 环境就绪：CLI=${v.cli?.path ?? '?'} 实例 port=${v.instance?.port ?? '?'}（${v.instance?.username ?? '?'}${v.instance?.inWorld ? '，世界内' : '，菜单'}）`
        : `❌ 不能操作游戏：${v?.text ?? v?.reason ?? 'unknown'}`),
      execute: async (args, exec) => {
        const agent = pickAgent(exec)
        const st = agent ? stateOf(agent) : null
        if (!st) return { ok: false, reason: 'no_state' }
        st.env = null                      // 强制重扫
        envCheckedAt.delete(agent)
        const env = await refreshEnv(st, now())
        if (env?.blocked) return { ok: false, reason: env.blocked.kind, text: explainBlocked(env.blocked), env, cli: env.server, instance: env.instance }
        return { ok: true, cli: env?.server, instance: env?.instance, source: env?.source ?? 'cli-core' }
      },
    }),
    /**
     * Ph7.4：团队面板的数据源（面板和这个工具吃同一份 JSON）。
     * 子代理（SR/AR/ESRC）靠自报：`store_set {store:"cr", key:"team.SR", value:{task,state,at}}`。
     */
    zff_team: makeTool({
      name: 'zff_team',
      description: '【团队】看 CR / SR 各自**当前在干什么**（一行摘要）。\n'
        + '· CR 由插件直接读（status + 最近决策 + 当前 job）；\n'
        + '· SR 只认它自己写的 CR store `team.SR`，没写就显示 unreported（不猜）。\n'
        + '玩家问"队友在干嘛/现在谁在跑"时调它，把 rows 翻成人话回答。',
      parameters: {},
      timeoutMs: 5000,
      render: (args, v) => (v?.ok
        ? v.rows.map((r) => `${r.role.padEnd(5)} ${String(r.state).padEnd(11)} ${r.task ?? '—'}${r.sinceText ? `  (${r.sinceText})` : ''}`).join('\n')
        : `❌ ${v?.error ?? '读不到团队状态'}`),
      execute: async (args, exec) => {
        const agent = pickAgent(exec)
        const st = agent ? stateOf(agent) : null
        return buildTeam({
          workspace: workspaceOf(agent),
          now: now(),
          cr: {
            status: statusOf(agent),
            presetId: agent ? presetIdOf(agent) : null,
            lastDecision: st?.lastDecision ?? null,
          },
        })
      },
    }),
    zff_prompts: makeTool({
      name: 'zff_prompts',
      description: '【提示词三件套 A/B/C】读或改两套 prompt：服务器陪玩（默认）或通关游戏。\n'
        + '`$DSH_HOME/zff-mc/prompts/{tools,rules,persona}.md`；通关版在 `prompts/completion/`。\n'
        + 'action：list（默认，看三份的来源/大小/生效文本）· save（要 slot + text，≤64 KB）· reset（回到包内默认）。\n'
        + 'mode：server / completion；默认跟随当前会话。保存后**下一个会话**生效。',
      parameters: {
        action: { type: 'string', enum: ['list', 'save', 'reset'], description: 'list / save / reset' },
        slot: { type: 'string', enum: ['tools', 'rules', 'persona'], description: 'A=tools / B=rules / C=persona' },
        mode: { type: 'string', enum: ['server', 'completion'], description: '编辑哪套 prompt；默认跟随当前会话' },
        text: { type: 'string', description: 'action=save 时的正文（UTF-8，≤64 KB）' },
      },
      timeoutMs: 10_000,
      render: (args, v) => (v?.ok === false ? `❌ ${v.error}` : JSON.stringify(v, null, 2)),
      execute: async (args, exec) => {
        const action = String(args?.action ?? 'list')
        try {
          const paths = args?.mode ? promptPathsForMode(args.mode) : (exec?.agent ? promptPaths(exec.agent) : promptPathsForMode('server'))
          if (action === 'save') {
            if (!slotMeta(args?.slot)) return { ok: false, error: 'slot 必须是 tools/rules/persona' }
            const r = saveSlot({ dir: paths.dir, slot: args.slot, text: String(args?.text ?? '') })
            log(`zff_prompts[${paths.mode}]：已保存 ${r.slot}（${r.bytes} 字节）`)
            return { ok: true, action, mode: paths.mode, ...r, note: '下一个会话生效' }
          }
          if (action === 'reset') {
            if (!slotMeta(args?.slot)) return { ok: false, error: 'slot 必须是 tools/rules/persona' }
            const r = resetSlot({ dir: paths.dir, slot: args.slot })
            log(`zff_prompts[${paths.mode}]：已恢复默认 ${r.slot}`)
            return { ok: true, action, mode: paths.mode, ...r }
          }
          const snap = promptsSnapshot({ dir: paths.dir, pkgRoot: paths.pkgRoot, brief: true })
          return { ok: true, action: 'list', mode: paths.mode, ...snap }
        } catch (e) {
          return { ok: false, error: String(e?.message ?? e) }
        }
      },
    }),

  }

  /**
   * Wrap one tool-core spec as a host tool definition.
   * The name deliberately keeps the historical `zff__*` prefix:
   *   · existing prompts/Part A keep working;
   *   · READONLY_GAME_TOOLS / toolAllowedInMode / countGameTools keep working;
   *   · the old name is therefore an alias for a full Ph10 cycle (M0 hard constraint).
   */
  const makeGameTool = (spec) => {
    const fullName = cfg.toolPrefix + spec.name
    const renderText = (value) => {
      if (value === undefined) return 'null'
      if (typeof value === 'string') return value
      try { return JSON.stringify(value) } catch { return String(value) }
    }
    return {
      name: fullName,
      description: spec.description,
      parameters: spec.schema,
      output: {
        schema: { type: 'object', properties: {}, additionalProperties: true },
        render: (_args, value) => [{ type: 'text', text: renderText(value) }],
      },
      timeoutMs: 600_000,
      async execute (args, exec) {
        const ws = workspaceOf(exec?.agent) || runtimeWorkspace || cfg.workspaceDir || process.cwd()
        const rt = await ensureRuntime(ws)
        await attachBridgeIfPossible(rt)
        const loop = await getLoop(exec?.agent, ws)
        const out = await loop.invoke(spec, args || {})
        // Binary screenshot result: host text tools have no image channel; return its JSON metadata.
        if (out.result?.__bridgeContent) out.result = loop.runtime.textOfBinary(out.result) ?? { ok: true }
        return losslessJson(out)
      },
    }
  }

  /**
   * Register the native zff__* game tools on demand. This is the "Harness layer"
   * toggle: it keeps `cli` for the normal mode, but exposes the full tool surface
   * when the player explicitly switches the transport.
   */
  const registerHarnessGameTools = (ws) => {
    if (nativeToolsRegistered) return { ok: true, already: true, count: toolRuntime?.toolCount ?? 0 }
    const reg = service('tools')
    if (!reg || typeof reg.register !== 'function') {
      return { ok: false, error: 'tools_service_unavailable' }
    }
    const target = String(ws || cfg.workspaceDir || process.cwd())
    if (!toolRuntime) {
      toolRuntime = createToolRuntime({ workspace: target, log: (m) => log(String(m)), persistChat: false })
      runtimeWorkspace = target
      runtimeReady = false
    }
    const specs = Array.isArray(toolRuntime.tools) ? toolRuntime.tools : []
    for (const spec of specs) reg.register(makeGameTool(spec))
    nativeToolsRegistered = true
    log(`Harness tools 已开启：注册 ${specs.length} 个原生 ${cfg.toolPrefix}* 工具`)
    return { ok: true, already: false, count: specs.length }
  }

  /* ── HTTP：设置页的数据面 ─────────────────────────────────────────── */
  const sendJson = (res, code, obj) => {
    try {
      const body = JSON.stringify(obj)
      res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body), 'cache-control': 'no-store' })
      res.end(body)
    } catch { try { res.end() } catch { /* 对端已断 */ } }
  }

  const readBody = (req) => new Promise((resolve) => {
    let data = ''
    try {
      req.on('data', (c) => { data += c; if (data.length > 2_000_000) data = data.slice(0, 2_000_000) })
      req.on('end', () => resolve(data))
      req.on('error', () => resolve(''))
    } catch { resolve('') }
  })

  /** 回环 + 同源栅栏（与 whale_craft 的 `/api/mc` 同一套思路，非认证层） */
  const trustedRequest = (req) => {
    const host = String(req?.headers?.host ?? '').toLowerCase()
    const bare = host.replace(/^\[|\]$/g, '').replace(/:\d+$/, '')
    const loopback = bare === 'localhost' || bare === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(bare)
    if (!loopback) return false
    if (req?.headers?.['sec-fetch-site'] === 'cross-site') return false
    const origin = req?.headers?.origin
    if (!origin) return true
    try { return new URL(origin).host.toLowerCase() === host } catch { return false }
  }

  /**
   * `/api/zff-mc/*`：
   *   GET    /prompts            三份快照（默认值 / 用户版 / 生效值）
   *   PUT    /prompts {slot,text} 保存
   *   DELETE /prompts?slot=      恢复默认
   *   GET    /status             状态
   *   POST   /pause {paused}     暂停/恢复
   */
  const handleApi = async (req, res) => {
    const url = new URL(String(req?.url ?? '/'), 'http://127.0.0.1')
    const path = url.pathname.replace(/\/+$/, '') || '/'
    if (!trustedRequest(req)) { res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }); res.end('forbidden'); return }
    const agent = pickAgent(null)
    try {
      if (path === '/api/zff-mc/prompts' && req.method === 'GET') {
        const mode = url.searchParams.get('mode') === 'completion' ? 'completion' : 'server'
        const paths = promptPathsForMode(mode)
        return sendJson(res, 200, { ok: true, mode, ...promptsSnapshot({ dir: paths.dir, pkgRoot: paths.pkgRoot }) })
      }
      if (path === '/api/zff-mc/prompts' && req.method === 'PUT') {
        const body = JSON.parse(await readBody(req) || '{}')
        const paths = promptPathsForMode(body?.mode === 'completion' ? 'completion' : 'server')
        const r = saveSlot({ dir: paths.dir, slot: body?.slot, text: String(body?.text ?? '') })
        return sendJson(res, 200, { ok: true, mode: paths.mode, ...r, note: '下一个会话生效' })
      }
      if (path === '/api/zff-mc/prompts' && req.method === 'DELETE') {
        const mode = url.searchParams.get('mode') === 'completion' ? 'completion' : 'server'
        const paths = promptPathsForMode(mode)
        const r = resetSlot({ dir: paths.dir, slot: url.searchParams.get('slot') })
        return sendJson(res, 200, { ok: true, mode: paths.mode, ...r })
      }
      if (path === '/api/zff-mc/status' && req.method === 'GET') {
        const st = agent ? stateOf(agent) : null
        const ws = workspaceOf(agent)
        return sendJson(res, 200, {
          ok: true, plugin: name, version: PLUGIN_VERSION, terminated,
          presetId: agent ? presetIdOf(agent) : null, isZffMode: agent ? isZffMode(agent) : false,
          resume: st ? { idleStreak: st.idleStreak, selfStreak: st.selfStreak, lowPower: st.lowPower === true, level: streakLevel(st, cfg), lastDecision: st.lastDecision ?? null } : null,
          runtime: ws ? readRuntimeSnapshot({ workspace: ws, now: now(), staleMaxMs: cfg.staleMaxMs }) : null,
          diagnostics: { ...diagnostics, errors: diagnostics.errors.slice(-10) },
        })
      }
      // ── M0：客户端状态（zff-mc CLI）+ 本会话游戏工具数 ──
      if (path === '/api/zff-mc/tools' && req.method === 'GET') {
        const agent = pickAgent(null)
        const ws = workspaceOf(agent)
        const gate = await checkClients(ws)
        const statusRun = await runCliJson(['status', '--json'], ws).catch(() => ({ ok: false, json: null }))
        const statusJson = statusRun.ok ? statusRun.json : null
        return sendJson(res, 200, {
          ok: true,
          status: {
            cli: true,
            connected: gate.ok,
            healthy: gate.ok,
            // This field is the ▶/⏸ switch, not "a client is connected".
            running: (() => { try { return runStateOf(agent).state === 'running' } catch { return false } })(),
            workspace: ws,
            cliPath: cliPath(),
            runtimeVersion: toolRuntime?.version ?? null,
            toolCount: toolRuntime?.toolCount ?? 132,
            source: gate.source,
            reason: gate.reason,
            detail: gate.message,
          },
          instances: gate.clients.map((i) => ({
            id: i.id ?? null, port: i.port, username: i.username ?? null, account: i.account ?? null,
            inWorld: i.inWorld === true, reachable: i.reachable !== false, live: i.live !== false,
            gameDir: i.gameDir ?? null,
          })),
          selected: gate.selected ? { username: gate.selected.username ?? null, port: gate.selected.port, inWorld: gate.selected.inWorld === true } : null,
          gameTools: agent && (!cfg.clientOnly || cfg.forceHarnessTools) ? countGameTools(agent) : null,
          clientOnly: cfg.clientOnly,
          forceHarnessTools: cfg.forceHarnessTools === true,
          nativeTools: nativeToolsRegistered,
          cli: statusJson,
        })
      }
      // ── Harness 原生工具开关：隐藏 cli，注册/放行 zff__* ──
      if (path === '/api/zff-mc/harness' && req.method === 'GET') {
        return sendJson(res, 200, {
          ok: true,
          enabled: cfg.forceHarnessTools === true,
          registered: nativeToolsRegistered,
          count: toolRuntime?.toolCount ?? 0,
          clientOnly: cfg.clientOnly,
        })
      }
      if (path === '/api/zff-mc/harness' && req.method === 'POST') {
        const body = JSON.parse(await readBody(req) || '{}')
        const enabled = body?.enabled === true
        const agent = agentFromRequest(req, url, body) || pickAgent(null)
        const ws = workspaceOf(agent)
        if (enabled) {
          const reg = registerHarnessGameTools(ws)
          if (!reg.ok) return sendJson(res, 200, { ok: false, error: reg.error })
        }
        cfg.forceHarnessTools = enabled
        const prev = readSettings(homeDir)
        writeSettings(homeDir, { ...prev, forceHarnessTools: enabled })
        if (agent) {
          // The policy kind includes the transport, so this releases the old visibility
          // restriction and re-applies with cli hidden or restored.
          policyKind.delete(agent)
          applyToolPolicy(agent)
        }
        return sendJson(res, 200, {
          ok: true,
          enabled,
          registered: nativeToolsRegistered,
          count: toolRuntime?.toolCount ?? 0,
          note: enabled ? '已切换到 Harness 原生工具；cli 已隐藏/禁用' : '已恢复 cli',
        })
      }
      if (path === '/api/zff-mc/tools' && req.method === 'POST') {
        // M0：没有可启动/关闭的 server。保留该端点只为让旧 UI 得到明确错误而不是 404。
        const body = JSON.parse(await readBody(req) || '{}')
        const action = String(body?.action ?? '')
        const ws = workspaceOf(pickAgent(null))
        if (action === 'refresh') {
          return sendJson(res, 200, { ok: true, action, cli: await checkClients(ws) })
        }
        return sendJson(res, 200, {
          ok: false,
          error: 'cli_only',
          message: 'M0 已移除 旧后台服务（57610/57611/57612）。请先启动 Minecraft 客户端，再用「开始游戏」；没有需要启动的后台服务。',
        })
      }
      // ▶/⏸ 运行开关（玩家点「开始游戏」/「进行中」）：GET 读状态，POST 切换
      if (path === '/api/zff-mc/usage' && req.method === 'GET') {
        const agent = pickAgent(null)
        const ws = workspaceOf(agent) || activeWorkspace || cfg.workspaceDir
        const snap = toolUsageSnapshot(ws, 200)
        return sendJson(res, 200, snap)
      }
      if (path === '/api/zff-mc/team' && req.method === 'GET') {
        const agent = pickAgent(null)
        const ws = workspaceOf(agent)
        const st = agent ? stateOf(agent) : null
        return sendJson(res, 200, buildTeam({
          workspace: ws,
          now: now(),
          cr: {
            status: statusOf(agent),
            presetId: agent ? presetIdOf(agent) : null,
            lastDecision: st?.lastDecision ?? null,
          },
        }))
      }
      if (path === '/api/zff-mc/run' && req.method === 'GET') {
        const agent = agentFromRequest(req, url, null)
        if (!agent) return sendJson(res, 200, { ok: false, error: 'no_session', message: '刷新页面，让页面带上当前会话 id' })
        const ws = workspaceOf(agent)
        if (!ws) return sendJson(res, 200, { ok: false, error: 'no_workspace' })
        const sid = sessionIdOf(agent)
        const r = readRun(ws, BOOT_ID, sid)
        // Read the bridge live instead of returning the connect-time inWorld snapshot: the
        // latter stays "menu" after entering a world and made the header say the wrong thing.
        const gate = await checkClients(ws)
        const env = {
          server: gate.selected || null,
          instance: gate.selected || null,
          blocked: gate.ok ? null : { kind: gate.reason || 'not_connected', detail: gate.message || null },
          source: gate.source,
        }
        return sendJson(res, 200, {
          ok: true,
          state: r.state,
          at: r.at,
          by: r.by,
          reset: r.reset === true,
          sessionId: sid,
          game: env,
        })
      }
      if (path === '/api/zff-mc/run' && req.method === 'POST') {
        const body = JSON.parse(await readBody(req) || '{}')
        const next = body?.state === 'running' ? 'running' : 'idle'
        const agent0 = agentFromRequest(req, url, body)
        if (!agent0) return sendJson(res, 200, { ok: false, error: 'no_session', message: '刷新页面，让页面带上当前会话 id' })
        const ws = workspaceOf(agent0)
        if (!ws) return sendJson(res, 200, { ok: false, error: 'no_workspace' })
        // ── M0：开始游戏前客户端必须存在（zff-mc clients）──
        //   · 没有客户端 / 多个客户端 → 返回错误，**保持 ▶**
        //   · 通过 → 记住选中的实例，交给注入与后续工具调用
        let gate = null
        if (next === 'running') {
          gate = await checkClients(ws)
          if (!gate.ok) {
            const map = {
              not_connected: '没有检测到 Minecraft 客户端：请先启动游戏并进入存档/服务器',
              multiple_instances: '检测到多个 Minecraft 客户端，无法确定操作哪一个：只开一个客户端',
              ambiguous_instance: '检测到同名的多个客户端，无法确定操作哪一个：只开一个客户端',
              instance_not_found: '指定的客户端不存在或心跳已过期：请确认游戏仍在运行',
              cli_missing: '找不到 zff-mc CLI：插件安装不完整',
              cli_error: 'zff-mc CLI 调用失败：请查看插件日志',
            }
            log('▶ 被拒绝：' + gate.reason + ' ' + (gate.message ?? ''))
            if (gate.source === 'none') {
              try {
                const stFail = stateOf(agent0)
                stFail.env = { at: now(), workspace: ws, server: null, instance: null, blocked: { kind: gate.reason, detail: gate.message } }
              } catch { /* 尽力 */ }
            }
            return sendJson(res, 200, {
              ok: false,
              error: gate.reason || 'not_connected',
              detail: map[gate.reason] ?? gate.message ?? null,
              state: 'idle',
              cli: gate.json,
            })
          }
          const st0 = stateOf(agent0)
          st0.env = {
            ...(st0.env || {}),
            at: now(),
            workspace: ws,
            server: toolRuntime ? { kind: 'cli', ok: true, runtimeVersion: toolRuntime.version, tools: toolRuntime.toolCount, workspace: ws, cli: cliPath() } : st0.env?.server,
            instance: gate.selected,
            blocked: null,
            source: gate.source,
            checkedAt: now(),
          }
        }
        const w = writeRun(ws, next, 'ui', BOOT_ID, now(), sessionIdOf(agent0))
        // 点 ▶ = 玩家明确要它干活：顺手清掉可能残留的"暂停"（比如上一轮 CI 自己在聊天里叫停过），
        // 否则会出现"按了开始却不动"的怪状态。
        if (next === 'running') {
          try { setPaused({ workspace: ws, paused: false, by: 'ui', reason: '玩家点了开始游戏', now: now() }) } catch { /* 尽力 */ }
        }
        log(next === 'running' ? '▶ 玩家点了「开始游戏」：续跑开关打开' : '⏸ 玩家点了「进行中」：结束游戏，停止续跑')
        // 🔴 关键：注入=唤醒。所以
        //   ▶：**应该**唤醒（这就是"开始游戏"这个动作本身）——但要等游戏真的进世界再叫；
        //   ⏸：**绝不能在它已经停下时注入**，否则"想暂停反而把它叫醒"（2026-11-01 实测踩到）。
        //       只有它此刻确实在跑（status=running）时，才把"停手"这句话塞进这一轮。
        // P7-6：只对**按 ▶ 的那个会话**注入，子代理/其它 ZFF 会话不再被叫醒（日志里重复两条的来源）。
        if (agent0 && isZffMode(agent0) && !isChildSession(agent0)) {
          const st = stateOf(agent0)
          if (next === 'running') {
            const inst = st.env?.instance
            if (inst?.inWorld) {
              try {
                inject(agent0, ((cfg.clientOnly && !cfg.forceHarnessTools)
                  ? '[ZFF MC] 玩家点了 ▶ 开始游戏：先 zff_client {action:"status"}，必要时 serve/connect，再 chat_turn 看有没有玩家消息。'
                  : '[ZFF MC] 玩家点了 ▶ 开始游戏：先 zff__get_state 确认在线，再 chat_turn 看有没有玩家消息。')
                  + '保持玩家伙伴的短句性格，用工具做事并遵守服务器规则。玩家消息只回复一次；之后继续执行同一任务，不要因为自动续跑再次回复，也不要停下来输出总结。直到完成、被挡住或玩家明确叫停。', 'ZFF MC：玩家点了开始游戏')
              } catch (e) { pushError('开始提示注入失败', e) }
            } else {
              st.pendingStart = true
              log('▶ 已打开开关，但游戏还没进世界：进世界后再唤醒它')
            }
          } else {
            if (statusOf(agent0) !== 'running') {
              // 已经停着的就什么都别发 —— 发一句"停手"只会把它重新叫醒
              st.pendingStart = false
            } else {
              try {
                inject(agent0, '[ZFF MC] 玩家按了 ⏸（结束游戏）：立刻停手，不要再调用任何游戏工具，用一句话汇报当前状态即可。', 'ZFF MC：玩家结束游戏')
              } catch (e) { pushError('停手提示注入失败', e) }
            }
          }
        }
        return sendJson(res, 200, {
          ok: true, state: w.state, at: w.at, sessionId: sessionIdOf(agent0), file: w.file,
          cli: gate?.json ?? null,
          game: gate ? {
            instance: gate.selected || null,
            server: gate.selected || null,
            blocked: gate.ok ? null : { kind: gate.reason || 'not_connected', detail: gate.message || null },
            source: gate.source,
          } : null,
        })
      }
      if (path === '/api/zff-mc/pause' && req.method === 'POST') {
        const body = JSON.parse(await readBody(req) || '{}')
        const ws = workspaceOf(agent)
        if (!ws) return sendJson(res, 200, { ok: false, error: 'no_workspace' })
        const w = setPaused({ workspace: ws, paused: body?.paused === true, by: 'web', reason: body?.reason ?? null, now: now() })
        return sendJson(res, 200, { ok: true, paused: body?.paused === true, file: w.file })
      }
      // 客户端门控用：哪些 preset 算 ZFF MC 模式（含启动器是否已配置），极小、不需要 sessionId
      if (path === '/api/zff-mc/presets' && req.method === 'GET') {
        return sendJson(res, 200, {
          ok: true,
          modePresets: Array.isArray(cfg.modePresets) ? cfg.modePresets : ['zff-mc'],
        })
      }
      // 设置页：游戏账号 / 续跑刹车 / 管理员 / 聊天规则。保存即生效（写 settings.json 并 apply 到内存）。
      if (path === '/api/zff-mc/settings' && req.method === 'GET') {
        const cwd = workspaceOf(pickAgent(null)) ?? process.cwd()
        return sendJson(res, 200, settingsView(cfg, homeDir, { cwd }))
      }
      if (path === '/api/zff-mc/settings' && req.method === 'PUT') {
        const body = JSON.parse(await readBody(req) || '{}')
        const patch = sanitizeSettingsPatch(body)
        const merged = mergeSettings(readSettings(homeDir), patch)
        writeSettings(homeDir, merged)
        applySettings(cfg, merged)                  // 立即生效（不含需要重启的字段：无）
        const cwd = workspaceOf(pickAgent(null)) ?? process.cwd()
        return sendJson(res, 200, { ok: true, ...settingsView(cfg, homeDir, { cwd }), patched: Object.keys(patch) })
      }
      // mustReply 关键词 + 聊天中断正则：写 旧后台 的 runtime/zff-chat-rules.json（它热加载）
      if (path === '/api/zff-mc/chat-rules' && req.method === 'GET') {
        const ws = workspaceOf(pickAgent(null))
        const file = ws ? join(ws, 'runtime', 'zff-chat-rules.json') : null
        let current = null
        try { current = file ? JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) : null } catch { current = null }
        return sendJson(res, 200, { ok: true, file, rules: current })
      }
      if (path === '/api/zff-mc/chat-rules' && req.method === 'PUT') {
        const ws = workspaceOf(pickAgent(null))
        if (!ws) return sendJson(res, 200, { ok: false, error: 'no_workspace' })
        const body = JSON.parse(await readBody(req) || '{}')
        const file = join(ws, 'runtime', 'zff-chat-rules.json')
        let prev = {}
        try { prev = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) } catch { prev = {} }
        const next = { ...prev }
        if (typeof body?.matcher === 'string') next.matcher = body.matcher
        if (typeof body?.enabled === 'boolean') next.enabled = body.enabled
        if (Array.isArray(body?.mustReplyKeywords)) next.mustReplyKeywords = body.mustReplyKeywords.filter((x) => typeof x === 'string')
        if (Array.isArray(body?.exemptTools)) next.exemptTools = body.exemptTools.filter((x) => typeof x === 'string')
        mkdirSync(join(ws, 'runtime'), { recursive: true })
        writeFileSync(file, JSON.stringify(next, null, 2) + '\n', 'utf8')
        return sendJson(res, 200, { ok: true, file, rules: next, note: '旧后台 会在下一次 ingest 时热加载' })
      }
      return sendJson(res, 404, { ok: false, error: `unknown endpoint ${req.method} ${path}` })
    } catch (e) {
      return sendJson(res, 200, { ok: false, error: String(e?.message ?? e) })
    }
  }

  /* ── 事件绑定 ─────────────────────────────────────────────────────── */
  const stateOf = (agent) => {
    const id = String(agent?.id ?? 'anonymous')
    let st = agents.get(id)
    if (!st) {
      st = {
        id, agent, wasRunning: false, idleSince: 0, turnEnds: 0,
        idleStreak: 0, selfStreak: 0, lowPower: false,
        lastInjectAt: 0, eventsAtInject: null, lastDecision: null, seenAt: now(),
        // Do not replay an old "你失败了" chat line when the user merely opens an
        // existing conversation/restarts DSH. Only deaths after this point notify.
        deathSeenAt: now(),
      }
      agents.set(id, st)
    }
    st.agent = agent
    st.seenAt = now()
    return st
  }

  const onAgent = (agent) => {
    if (!agent?.id) return null
    const st = stateOf(agent)
    try { applyToolPolicy(agent) } catch (e) { pushError('套用工具策略失败', e) }
    return st
  }

  const installEvents = () => {
    const offs = []
    const on = (ev, fn) => { try { const off = ctx.on(ev, fn); if (typeof off === 'function') offs.push(off) } catch { /* 宿主没有这个事件 */ } }
    on('agent/created', (payload) => { const a = payload?.agent; if (a) onAgent(a) })
    on('agent/session-start', (payload) => { const a = payload?.agent; if (a) onAgent(a) })
    // 模式切换：两个**位置参数**（whale_craft/index.js:4575 的证据）
    on('agent-preset/selected', (sessionId /* , presetId */) => {
      const a = safeAgentById(sessionId)
      if (a) onAgent(a)
    })
    // 每步请求之前：提示词注入点（waterfall，**必须交棒**）
    on('agent/pre-step', (payload, next) => {
      if (typeof next !== 'function') {
        try { return enterWithPrompts(payload?.agent, payload) } catch { return undefined }
      }
      const inner = next()
      const wrap = (d) => enterWithPrompts(payload?.agent, d)
      if (inner && typeof inner.then === 'function') return inner.then(wrap)
      return wrap(inner)
    })
    return () => { for (const off of offs) { try { off?.() } catch { /* 尽力 */ } } }
  }

  const safeAgentById = (sessionId) => {
    const id = String(sessionId ?? '')
    if (!id) return null
    const known = agents.get(id)?.agent
    if (known) return known
    try { return service('agents')?.get?.(id) ?? null } catch { return null }
  }

  /* ── 生命周期 ─────────────────────────────────────────────────────── */
  const runTick = async () => {
    try {
      const t = now()
      for (const st of [...agents.values()]) {
        try { await tick(st, t) } catch (e) { pushError(`tick(${st?.id}) 失败`, e) }
      }
    } catch (e) { pushError('定时器回调失败（已吞，进程不受影响）', e) }
  }

  const start = () => {
    if (started) return api
    started = true
    // ① 工具注册
    try {
      const reg = service('tools')
      if (reg && typeof reg.register === 'function') {
        for (const tool of Object.values(tools)) {
          // CLI 版本只把命令行入口暴露给模型；zff_client 保留给插件内部/兼容 profile，
          // 但不再作为 DeepSeek 可直接调用的工具。
          if (cfg.clientOnly && tool.name === 'zff_client') continue
          const execute = tool.execute
          reg.register({
            ...tool,
            async execute (args, exec) {
              return losslessJson(await execute.call(tool, args, exec))
            },
          })
        }
        log(`已注册 ${Object.values(tools).filter((t) => !(cfg.clientOnly && t.name === 'zff_client')).length} 个工具：${Object.values(tools).filter((t) => !(cfg.clientOnly && t.name === 'zff_client')).map((t) => t.name).join(', ')}`)
      } else {
        log('⚠️ 拿不到 tools 服务：工具不会注册（插件其余功能照常）')
      }
    } catch (e) { pushError('注册工具失败', e) }

    // ①.5 M0/M1：把 134 个游戏工具注册成插件原生工具（名字仍是 zff__*）。
    //     旧 DSH 旧后台 连接已删除；AI 看到的工具名/描述/JSON 结果保持不变。
    try {
      const reg = service('tools')
      const preWs = String(cfg.workspaceDir ?? process.cwd())
      if (reg && typeof reg.register === 'function') {
        if (!cfg.clientOnly) {
        const catalog = createToolRuntime({ workspace: preWs, log: (m) => log(String(m)), persistChat: false })
        toolRuntime = catalog
        runtimeWorkspace = preWs
        runtimeReady = false
        // Root transaction/task tools (wait-event, task control, scripts, session memory).
    const rootDescriptions = {
      wait_event: '空转等待游戏事件，最多 30 秒；唯一允许阻塞的调用。',
      task_list: '列出本轮任务对象。',
      task_status: '查询任务状态/结果。',
      task_cancel: '取消任务（同时取消关联 Bridge job）。',
      task_suspend: '挂起任务（协作式）。',
      task_resume: '恢复任务。',
      run_script: '执行受限 JS 事务脚本；返回 taskId。',
      observe: '立即返回最近感知快照。',
      memory_read: '读取当前 session 的插件记忆。',
      memory_write: '写入/追加当前 session 的记忆。',
      memory_list: '列出工作区 session 记忆。',
    }
    for (const rootName of ROOT_TOOL_NAMES) {
      const fullName = cfg.toolPrefix + rootName
      reg.register({
        name: fullName,
        description: ROOT_TOOL_SPECS[rootName]?.description || rootDescriptions[rootName] || rootName,
        parameters: ROOT_TOOL_SPECS[rootName]?.parameters || { type: 'object', properties: {}, additionalProperties: true },
        output: { schema: { type: 'object', properties: {}, additionalProperties: true }, render: (_a, v) => [{ type: 'text', text: JSON.stringify(v) }] },
        timeoutMs: 600_000,
        async execute (args, exec) {
          const ws = workspaceOf(exec?.agent) || runtimeWorkspace || cfg.workspaceDir || process.cwd()
          const loop = await getLoop(exec?.agent, ws)
          return await loop.rootTool(rootName, args || {})
        },
      })
    }
    for (const spec of catalog.tools) reg.register(makeGameTool(spec))
        nativeToolsRegistered = true
        log(`已注册 ${catalog.tools.length} 个游戏工具（${cfg.toolPrefix}*，in-process tool core）`)
        } else {
          log('clientOnly：插件不注册游戏工具；使用 zff_client 代理独立 client')
          if (cfg.forceHarnessTools) {
            const r = registerHarnessGameTools(preWs)
            log(r.ok ? `forceHarnessTools：已注册 ${r.count} 个原生游戏工具` : `forceHarnessTools 注册失败：${r.error}`)
          }
        }
      } else {
        log('⚠️ 拿不到 tools 服务：134 个游戏工具不会注册')
      }
    } catch (e) { pushError('注册游戏工具失败', e) }

    // ② 工具守卫：ZFF MC Mode 里只放行 zff__* + 文件/待办 + 本插件工具
    try {
      const reg = service('tools')
      if (reg && typeof reg.guard === 'function') {
        guardDisposer = reg.guard((exec) => {
          try {
            const agent = exec?.agent
            if (!agent || !isZffMode(agent)) return undefined
            const n = String(exec?.name ?? '')
            if (toolAllowedInMode(n, agent)) return undefined
            if (n.startsWith(cfg.toolPrefix)) {
              return `游戏已结束（玩家按的是 ▶）：只能查看状态，不能操作世界。要动手请让玩家点「开始游戏」变成 ⏸。`
            }
            return `ZFF MC Mode 里只能调游戏工具（${cfg.toolPrefix}*）和少量文件/待办工具；「${n}」不在允许面里。`
          } catch { return undefined }
        })
      }
    } catch (e) { pushError('注册工具守卫失败（不可见性限制仍然生效）', e) }

    // ③ HTTP 路由（设置页数据面）
    try {
      const ws = service('webServer')
      if (ws && typeof ws.register === 'function') {
        const route = { kind: 'prefix', path: '/api/zff-mc', handler: (req, res) => { handleApi(req, res) } }
        routeDisposer = ws.register(route)
        log('已注册 /api/zff-mc 路由（设置页）')
      } else {
        log('⚠️ 拿不到 webServer 服务：设置页无法读写提示词（可用 zff_prompts 工具代替）')
      }
    } catch (e) { pushError('注册 HTTP 路由失败', e) }

    // ③.5 M0：没有 server/daemon 需要预启动。工具核心是 in-process 的，
    //      真正的客户端连接在 refreshEnv / 工具调用时按需发现。

    // ④ 事件
    try { api._offEvents = installEvents() } catch (e) { pushError('安装事件监听失败', e) }

    // ⑤ 轮询（没有 turn-end 钩子，只能自己看 agent.status）
    try {
      timer = setInterval(() => { void runTick() }, cfg.tickMs)
      timer.unref?.()
      // Death must be noticed before the next 10s resume tick.
      deathTimer = setInterval(() => {
        const t = now()
        for (const st of [...agents.values()]) {
          void checkDeathNotice(st, t).catch(() => {})
        }
      }, 1500)
      deathTimer.unref?.()
    } catch (e) { pushError('起定时器失败（自动续跑不会工作）', e) }

    log(`ZFF MC 已就绪（modePresets=${cfg.modePresets.join('/')}；tick=${cfg.tickMs}ms；promptDir=${promptDir}）`)
    return api
  }

  const stop = () => {
    started = false
    if (timer) { try { clearInterval(timer) } catch { /* 已清 */ } timer = null }
    if (deathTimer) { try { clearInterval(deathTimer) } catch { /* 已清 */ } deathTimer = null }
    try { api._offEvents?.() } catch { /* 尽力 */ }
    try { routeDisposer?.() } catch { /* 尽力 */ }
    try { guardDisposer?.() } catch { /* 尽力 */ }
    for (const release of [...restrictReleases]) { try { release() } catch { /* 尽力 */ } }
    restrictReleases.clear()
    // M0：只停工具核心的后台轮询；没有 server/daemon 进程需要清理。
    try { embeddedClient?.child?.kill?.() } catch { /* 尽力 */ }
    embeddedClient = null
    try { toolRuntime?.stopPoller?.() } catch (e) { pushError('停止工具核心轮询失败（已吞）', e) }
    toolRuntime = null
    runtimeWorkspace = null
    runtimeReady = false
    log('ZFF MC 已停止')
  }

  const api = {
    name,
    version: PLUGIN_VERSION,
    config: cfg,
    home: zffHome,
    promptDir,
    defaultsRoot,
    agents,
    diagnostics,
    tools,
    // 自检/调试入口（**不要**在运行时乱调）
    start,
    stop,
    stateOf,
    tick,
    handleTurnEnd,
    inject,
    enterWithPrompts,
    buildPromptBundle,
    applyToolPolicy,
    isZffMode,
    presetIdOf,
    workspaceOf,
    handleApi,
    get terminated () { return terminated },
    setTerminated (v) { terminated = v === true },
    get pendingNotices () { return pendingNotices },
    get timerId () { return timer ? true : false },
  }
  return api
}

/** 插件版本（读包内 package.json；读不到给 unknown） */
const PLUGIN_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version ?? 'unknown'
  } catch { return 'unknown' }
})()

/** 稳定的短指纹（djb2 → base36）：用来判断"提示词内容变了没有" */
export function hashString (s) {
  let h = 5381
  const str = String(s ?? '')
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0
  return h.toString(36) + ':' + str.length.toString(36)
}

/* ══════════════════════════════════════════════════════════════════════════
 * 宿主入口
 * ══════════════════════════════════════════════════════════════════════════ */

/**
 * cordis 插件入口。`config` 由宿主按 `Config` schema 传进来（拿不到 schemastery 时就是原样透传）。
 * @param {any} ctx
 * @param {object} [rawConfig]
 */
export function apply (ctx, rawConfig) {
  // 🔴 2026-11-01 真机事故：`createZffPlugin` 里任何一次抛错（当时是 `ctx.get('dshHomePath')`
  //    返回函数导致 join() 抛 TypeError）都会让 cordis 判「entry did not activate」，
  //    而 Electron 的 web boot 把"有 entry 没激活"当成**致命错误** → DSH 起不来。
  //    第三方插件绝不该有这种权力：这里兜住一切，失败就退化成空插件，宿主照常启动。
  try {
    const plugin = createZffPlugin({ ctx, config: rawConfig ?? {}, logger: (m) => { try { ctx?.logger?.info?.(m) } catch { /* 宿主 logger 不可用 */ } } })
    plugin.start()
    try { ctx?.effect?.(() => () => plugin.stop()) } catch { /* 老宿主没有 effect */ }
    return plugin
  } catch (e) {
    const detail = e && e.stack ? e.stack : String(e)
    try { ctx?.logger?.error?.(`[zff-mc] 插件启动失败，已降级为空插件（不影响 DSH）：${detail}`) } catch { /* ignore */ }
    try { console.error('[zff-mc] 插件启动失败，已降级为空插件：' + detail) } catch { /* ignore */ }
    return { name: 'zff-mc', start () {}, stop () {} }
  }
}
