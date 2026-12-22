/**
 * Standalone ZFF client core.
 *
 * It owns the game-facing runtime, the per-session observation/task loop and the
 * instance lease. Other agents can use the HTTP API or the SDK without DSH.
 */
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'

import { createToolRuntime, LoopRuntime, ROOT_TOOL_NAMES } from './engine.mjs'
import { LeaseManager } from './leases.mjs'
import { InstanceService } from './instances.mjs'
import { clientPaths, ensureDir } from './paths.mjs'
import { GameManager } from './game-manager.mjs'
import { ToolPackageManager } from './packages.mjs'
import { fileURLToPath } from 'node:url'

const CATALOG = (() => {
  const candidates = [
    new URL('../../plugin/zff-mc/src/tool-core/tools/catalog.json', import.meta.url),
    new URL('../vendor/zff-mc/src/tool-core/tools/catalog.json', import.meta.url),
  ]
  for (const u of candidates) { try { return JSON.parse(fs.readFileSync(u, 'utf8')) } catch { /* next */ } }
  return { tools: [] }
})()
const MOD_OWNER = new Map(CATALOG.tools.filter((t) => t.modId && t.modId !== 'minecraft').map((t) => [t.name, t.modId]))

export class ZffClient extends EventEmitter {
  constructor ({ workspace = process.cwd(), home = null, stateDir = null, sessionId = null, log = null } = {}) {
    super()
    this.paths = clientPaths({ home: home || undefined, workspace })
    ensureDir(this.paths.workspace)
    this.workspace = this.paths.workspace
    this.stateDir = stateDir
    this.sessionId = sessionId || `client-${process.pid}-${Date.now().toString(36)}`
    this.log = typeof log === 'function' ? log : () => {}
    this.runtime = null
    this.loop = null
    this.active = null
    this.ownerId = `client-${process.pid}-${Math.random().toString(36).slice(2, 10)}`
    this.leases = new LeaseManager({ dir: this.paths.leases, ownerId: this.ownerId })
    this.instances = null
    this.game = new GameManager({ client: this, paths: this.paths })
    const here = path.dirname(fileURLToPath(import.meta.url))
    this.modVersions = {}
    this.packages = new ToolPackageManager({ dirs: [path.join(here, '..', 'zpck'), this.paths.packages, path.join(this.workspace, '.zff', 'zpck')], mods: {}, installDir: this.paths.packages })
    this.startedAt = Date.now()
  }

  async init () {
    if (this.runtime) return this
    this.runtime = createToolRuntime({ workspace: this.workspace, stateDir: this.stateDir, log: this.log, persistChat: false })
    await this.runtime.init()
    this.runtime.startPoller(500)
    this.instances = new InstanceService({
      stateDir: this.stateDir,
      workspace: this.workspace,
      leases: this.leases,
      bridge: this.runtime.store,
    })
    return this
  }

  async listInstances (opts = {}) {
    await this.init()
    this.instances.addSearchDir(this.game?.active?.gameDir)
    return await this.instances.list(opts)
  }

  async connect (selector = null) {
    await this.init()
    if (this.active) return this.status()
    this.instances.addSearchDir(this.game?.active?.gameDir)
    const inst = await this.instances.connect(selector)
    this.active = inst
    this.loop = new LoopRuntime({
      runtime: this.runtime,
      workspace: this.workspace,
      sessionId: this.sessionId,
    })
    await this._refreshMods()
    this.emit('connected', this.status())
    return this.status()
  }

  async _refreshMods () {
    let info = null
    try { info = await this.runtime.store.info() } catch { /* disconnected */ }
    const versions = info?.modVersions && typeof info.modVersions === 'object' ? info.modVersions : {}
    const flags = info?.mods && typeof info.mods === 'object' ? info.mods : {}
    const mods = { ...versions }
    for (const [id, loaded] of Object.entries(flags)) if (loaded && !mods[id]) mods[id] = '*'
    this.modVersions = mods
    this.packages.setMods(mods)
    return { mods, packages: this.packages.list() }
  }

  modInfo () {
    return { ok: true, mods: this.modVersions, packages: this.packages.list() }
  }

  async installPackage (file, opts = {}) {
    const r = this.packages.install(file, opts)
    this.packages.setMods(this.modVersions)
    return { ...r, packages: this.packages.list() }
  }

  removePackage (id, version = null) {
    return this.packages.remove(id, version)
  }

  async disconnect () {
    if (this.loop) {
      this.loop.stop()
      this.loop = null
    }
    if (this.instances) await this.instances.disconnect()
    this.active = null
    this.emit('disconnected')
    return { ok: true }
  }

  async launchGame (opts = {}) {
    await this.init()
    return await this.game.launch(opts)
  }

  async stopGame () {
    return await this.game.stop()
  }

  gameStatus () {
    return this.game.status()
  }

  async close () {
    try { await this.game.stop() } catch { /* ignore */ }
    await this.disconnect()
    this.leases.releaseAll()
    try { this.runtime?.stopPoller?.() } catch { /* ignore */ }
    this.runtime = null
    this.removeAllListeners()
  }

  _requireConnected () {
    if (!this.loop || !this.active) {
      const e = new Error('not_connected')
      e.code = 'not_connected'
      throw e
    }
    return this.loop
  }

  _cleanName (name) {
    return String(name || '').replace(/^zff__/, '')
  }

  listTools ({ includeRoot = true } = {}) {
    const active = this.packages?.activeTools?.() || new Map()
    const game = (this.runtime?.tools || [])
      .map((t) => {
        const modId = MOD_OWNER.get(t.name) || null
        const available = !modId || active.has(t.name)
        return { name: t.name, description: t.description, parameters: t.schema, kind: 'game', modId, available }
      })
      .filter((t) => t.available)
      .map(({ available, ...t }) => t)
    const packageTools = [...active.values()]
      .filter((t) => !t.builtin && !(this.runtime?.tools || []).some((x) => x.name === t.name))
      .map((t) => ({ name: t.name, description: t.description, parameters: t.parameters, kind: 'package', modId: t.packageId }))
    const roots = includeRoot
      ? ROOT_TOOL_NAMES.map((name) => ({ name, description: '', parameters: {}, kind: 'root', modId: null }))
      : []
    return [...roots, ...game, ...packageTools]
  }

  async call (name, args = {}, { taskId = null } = {}) {
    const tool = this._cleanName(name)
    const loop = this._requireConnected()
    if (ROOT_TOOL_NAMES.includes(tool)) return await loop.rootTool(tool, args || {})
    const active = this.packages?.activeTools?.() || new Map()
    const pkg = active.get(tool)
    if (MOD_OWNER.has(tool) && !pkg) {
      const e = new Error(`tool_unavailable_mod: ${tool} requires ${MOD_OWNER.get(tool)} with a matching zpck`)
      e.code = 'tool_unavailable_mod'
      throw e
    }
    if (pkg && pkg.bridgeTool && !(this.runtime.tools || []).some((t) => t.name === tool)) {
      return await this.runtime.store.rpc(pkg.bridgeTool, args || {}, 30)
    }
    const spec = (this.runtime.tools || []).find((t) => t.name === tool)
    if (!spec) {
      const e = new Error(`unknown_tool: ${tool}`)
      e.code = 'unknown_tool'
      throw e
    }
    return await loop.invoke(spec, args || {}, { taskId })
  }

  async task (taskId) {
    const loop = this._requireConnected()
    return await loop.rootTool('task_status', { taskId })
  }

  async taskList () {
    const loop = this._requireConnected()
    return await loop.rootTool('task_list', {})
  }

  async cancelTask (taskId) {
    const loop = this._requireConnected()
    return await loop.rootTool('task_cancel', { taskId })
  }

  async observe () {
    const loop = this._requireConnected()
    return { ok: true, observation: loop.observation.snapshot() }
  }

  async waitEvent (args = {}) {
    const loop = this._requireConnected()
    return await loop.rootTool('wait_event', args)
  }

  async runScript (script, opts = {}) {
    const loop = this._requireConnected()
    return await loop.rootTool('run_script', { script, ...opts })
  }

  async statusLive () {
    await this.init()
    if (this.active) {
      try {
        const info = await this.runtime.store.info()
        if (info && typeof info === 'object') {
          // `active` is a connect-time snapshot. The bridge lives independently of the
          // client's connect moment, so entering/leaving a world must be refreshed here.
          this.active.inWorld = info.inWorld === true
          if (info.player) this.active.username = info.player
          if (info.inWorld === true) this.active.inWorldAt = Date.now()
        }
      } catch { /* disconnected is represented by status() */ }
    }
    return this.status()
  }

  status () {
    return {
      ok: true,
      pid: process.pid,
      version: '0.1.0',
      workspace: this.workspace,
      sessionId: this.sessionId,
      startedAt: this.startedAt,
      connected: Boolean(this.active && this.loop),
      game: this.game ? this.game.status().game : null,
      instance: this.active
        ? {
            id: this.active.id,
            port: this.active.port,
            gameDir: this.active.gameDir,
            username: this.active.username ?? null,
            inWorld: this.active.inWorld ?? null,
            mine: true,
          }
        : null,
      tools: this.runtime
        ? { game: this.runtime.toolCount, root: ROOT_TOOL_NAMES.length }
        : null,
    }
  }
}

export function createClient (opts) {
  return new ZffClient(opts)
}

export { clientPaths } from './paths.mjs'
export { LeaseManager, instanceKey } from './leases.mjs'
export { InstanceService } from './instances.mjs'
