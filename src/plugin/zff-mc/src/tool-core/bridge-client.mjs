/**
 * ZFF MC / tool-core/bridge-client.mjs —— Bridge 实例发现与 loopback JSON-RPC 客户端。
 *
 * 这是从旧 `旧 adapter` 的 BridgeStore 抽出来的 transport-independent 版本：
 *   · 旧后台（迁移期）与 zff-mc CLI / DSH 插件都用这一份；
 *   · 实例注册文件在 `%LOCALAPPDATA%\\state\\headlessmc-mcp\\instances\\*.json`
 *     （或 `MC_STATE_DIR` / `--state-dir`）；
 *   · token 只在内存里用于 Authorization 头，**任何返回值、错误、日志、stdout 都不包含它**。
 */
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

export const EXPIRE_MS = 20_000
export const PROTOCOL = 1

export class BridgeError extends Error {
  constructor (code, message, partial = false) {
    super(message)
    this.name = 'BridgeError'
    this.code = code
    this.partial = partial
  }
}

export function codeOf (e) {
  if (e instanceof BridgeError) return e.code
  if (e && (e.name === 'AbortError' || e.name === 'TimeoutError')) return 'timeout'
  return 'internal'
}

export function defaultStateDir () {
  if (process.env.MC_STATE_DIR) return path.resolve(process.env.MC_STATE_DIR)
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
    return path.join(local, 'state', 'headlessmc-mcp')
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'headlessmc-mcp')
  }
  const xdg = process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state')
  return path.join(xdg, 'headlessmc-mcp')
}

export function instancesDir (stateDir) {
  const base = stateDir ? path.resolve(stateDir) : defaultStateDir()
  return path.basename(base) === 'instances' ? base : path.join(base, 'instances')
}

/** Public view: token is always stripped. Shape kept compatible with the old 旧后台. */
export function sanitizeInstance (inst, file) {
  const heartbeatAt = Number(inst?.heartbeatAt)
  return {
    file: file ? path.basename(file) : undefined,
    path: file,
    port: inst?.port,
    bridgeVersion: inst?.bridgeVersion,
    loader: inst?.loader,
    mcVersion: inst?.mcVersion,
    gameDir: inst?.gameDir,
    started: inst?.started,
    heartbeatAt: Number.isFinite(heartbeatAt) ? heartbeatAt : null,
    ageMs: Number.isFinite(heartbeatAt) ? Date.now() - heartbeatAt : null,
    live: Number.isFinite(heartbeatAt) && Date.now() - heartbeatAt <= EXPIRE_MS,
  }
}

function trimSlash (s) {
  return String(s || '').replace(/[\\/]+$/, '')
}

export class BridgeClient {
  constructor ({ stateDir, instanceFile, tokenFile, timeoutMs = 60_000, workspace = null } = {}) {
    this.stateDir = stateDir ? path.resolve(stateDir) : null
    this.dir = instancesDir(this.stateDir)
    this.extraDirs = new Set()
    this.workspace = workspace ? path.resolve(workspace) : null
    this.active = null
    this.lastDiscover = 0
    this.pinned = false
    this.activeJobs = new Map()
    this.defaultTimeoutMs = timeoutMs
    this._manual = instanceFile ? { instanceFile: path.resolve(instanceFile), tokenFile: tokenFile ? path.resolve(tokenFile) : null } : null
  }

  /** Register an extra state/instances root (e.g. <gameDir> or <gameDir>/.mcpbridge). */
  addSearchDir (dir) {
    if (!dir) return
    const resolved = path.resolve(dir)
    const roots = path.basename(resolved) === 'instances'
      ? [resolved]
      : [path.join(resolved, 'instances'), path.join(resolved, '.mcpbridge', 'instances')]
    for (const normalized of roots) {
      if (normalized !== this.dir) this.extraDirs.add(normalized)
    }
  }

  async listInstances (includeExpired = false) {
    const dirs = [this.dir, ...this.extraDirs]
    const files = []
    for (const dir of dirs) {
      let names = []
      try { names = await fsp.readdir(dir) } catch { continue }
      for (const name of names) {
        if (name.endsWith('.json')) files.push(path.join(dir, name))
      }
    }
    const out = []
    for (const file of [...new Set(files)]) {
      try {
        const raw = await fsp.readFile(file, 'utf8')
        const inst = JSON.parse(raw.replace(/^\uFEFF/, ''))
        if (!Number.isInteger(inst.protocol) || inst.protocol < 1 || !Number.isInteger(inst.port) || !inst.token) continue
        const view = sanitizeInstance(inst, file)
        if (!includeExpired && !view.live) continue
        out.push({ ...view, token: inst.token })
      } catch {
        // Half-written registration: the heartbeat will rewrite it.
      }
    }
    out.sort((a, b) => (b.heartbeatAt || 0) - (a.heartbeatAt || 0))
    return out
  }

  /**
   * Instance list with the in-game player name / inWorld flag. The registration file cannot know
   * the player before login, so the only honest source is `GET /info` on the bridge.
   */
  async describeInstances (includeExpired = false, { maxExpired = 4, instanceId = null, probeTimeoutMs = 1200, includeMeta = false } = {}) {
    const all = await this.listInstances(includeExpired)
    let list = all
    if (instanceId) {
      // Explicit --instance: probe only the matching registration(s), never all 60 stale files.
      list = all.filter((x) => instanceMatches(x, instanceId))
    }
    // Probing every dead port would take minutes. Probe live instances + the newest few expired ones;
    // the remaining expired registrations are still listed, marked `probed:false` when includeMeta.
    const probeKeys = new Set()
    for (const x of list.filter((v) => v.live)) probeKeys.add(x.path)
    for (const x of list.filter((v) => !v.live)
      .sort((a, b) => (b.heartbeatAt || 0) - (a.heartbeatAt || 0))
      .slice(0, Math.max(0, Number(maxExpired) || 0))) probeKeys.add(x.path)
    const out = []
    for (const view of list) {
      const { token, ...rest } = view
      if (!probeKeys.has(view.path)) {
        const base = sanitizeInstance(view, view.path)
        out.push(includeMeta
          ? { ...base, username: null, account: null, inWorld: null, reachable: false, probed: false }
          : { ...base, username: null, account: null, inWorld: null })
        continue
      }
      let username = null
      let account = null
      let inWorld = null
      let reachable = false
      try {
        const infoRes = await fetch(`http://127.0.0.1:${view.port}/info`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(Math.max(100, Number(probeTimeoutMs) || 1200)),
        })
        if (infoRes.ok) {
          reachable = true
          const info = await infoRes.json()
          if (typeof info?.player === 'string' && info.player.trim()) username = info.player.trim()
          if (typeof info?.account === 'string' && info.account.trim()) account = info.account.trim()
          if (typeof info?.inWorld === 'boolean') inWorld = info.inWorld
        }
      } catch { /* bridge gone between listing and probing */ }
      out.push(includeMeta
        ? { ...rest, username, account, inWorld, reachable, probed: true }
        : { ...rest, username, account, inWorld })
    }
    return out
  }

  async probe (inst) {
    const base = `http://127.0.0.1:${inst.port}`
    const health = await fetch(`${base}/health`, { signal: AbortSignal.timeout(1500) })
    if (health.status !== 200) throw new BridgeError('disconnected', 'bridge health check failed')
    const infoRes = await fetch(`${base}/info`, {
      headers: { Authorization: `Bearer ${inst.token}` },
      signal: AbortSignal.timeout(1500),
    })
    if (infoRes.status === 401) throw new BridgeError('no_permission', 'bridge rejected the bearer token')
    if (infoRes.status !== 200) throw new BridgeError('disconnected', 'bridge info request failed')
    const info = await infoRes.json()
    return { ...inst, info, base }
  }

  async ensure (force = false) {
    if (!force && this.pinned && this.active) return this.active
    if (!force && this.active && this.active.path) {
      try {
        const raw = JSON.parse(await fsp.readFile(this.active.path, 'utf8'))
        if (typeof raw.heartbeatAt === 'number' && Date.now() - raw.heartbeatAt <= EXPIRE_MS) {
          this.active.heartbeatAt = raw.heartbeatAt
          return this.active
        }
      } catch {
        // registration disappeared; fall through to discovery
      }
    }
    if (!force && this.active && this.active.heartbeatAt && Date.now() - this.active.heartbeatAt < EXPIRE_MS) {
      return this.active
    }
    if (!force && Date.now() - this.lastDiscover < 1_000) {
      throw new BridgeError('not_loaded', 'no live Minecraft bridge registration')
    }
    this.lastDiscover = Date.now()
    const live = await this.listInstances(false)
    if (!live.length) throw new BridgeError('not_loaded', 'no live Minecraft bridge registration; start the client and wait for the heartbeat')
    let lastError = null
    const probed = []
    for (const inst of live) {
      try {
        probed.push(await this.probe(inst))
      } catch (e) {
        lastError = e
      }
    }
    if (probed.length) {
      probed.sort((a, b) => {
        const aw = a.info && a.info.inWorld ? 1 : 0
        const bw = b.info && b.info.inWorld ? 1 : 0
        if (aw !== bw) return bw - aw
        return (b.heartbeatAt || 0) - (a.heartbeatAt || 0)
      })
      this.active = probed[0]
      return this.active
    }
    throw lastError instanceof BridgeError ? lastError : new BridgeError('disconnected', 'no bridge answered on the registered ports')
  }

  async attach ({ instanceFile, port, tokenFile } = {}) {
    let inst = null
    if (instanceFile) {
      const file = path.resolve(instanceFile)
      const raw = await fsp.readFile(file, 'utf8')
      inst = JSON.parse(raw.replace(/^\uFEFF/, ''))
      inst._file = file
    } else if (port) {
      if (!tokenFile) throw new BridgeError('no_permission', 'manual port attach needs --token-file; tokens are never accepted inline')
      const token = (await fsp.readFile(path.resolve(tokenFile), 'utf8')).trim()
      if (!token) throw new BridgeError('no_permission', 'token file is empty')
      inst = { protocol: PROTOCOL, port: Number(port), token, heartbeatAt: Date.now() }
    } else {
      throw new BridgeError('internal', 'attach needs instanceFile or port+tokenFile')
    }
    if (!Number.isInteger(inst.port) || inst.port < 1 || inst.port > 65535 || !inst.token) {
      throw new BridgeError('internal', 'invalid instance registration')
    }
    const probed = await this.probe({ ...inst, heartbeatAt: inst.heartbeatAt || Date.now() })
    this.active = probed
    this.pinned = true
    return probed
  }

  async rpc (tool, args, timeoutSeconds) {
    const inst = await this.ensure()
    const controller = new AbortController()
    const timeout = Math.max(2_000, Math.min(600, timeoutSeconds || 60) * 1000 + 2_000)
    const timer = setTimeout(() => controller.abort(), timeout)
    try {
      const res = await fetch(`${inst.base}/rpc`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${inst.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool, args: args || {}, timeoutSeconds: timeoutSeconds || 0 }),
        signal: controller.signal,
      })
      const text = await res.text()
      let json = null
      try { json = text ? JSON.parse(text) : null } catch { json = null }
      if (res.status === 401) throw new BridgeError('no_permission', 'bridge rejected the bearer token')
      if (!res.ok) throw new BridgeError('disconnected', `bridge returned HTTP ${res.status}`)
      if (!json || json.ok === false) {
        throw new BridgeError(json && json.error ? json.error : 'internal', (json && json.message) || 'bridge tool failed', !!(json && json.partial))
      }
      if (json.jobId) {
        this.activeJobs.set(json.jobId, { tool, at: Date.now() })
        return { jobId: json.jobId, state: json.state, tool: json.tool, job: json.job }
      }
      return json.result !== undefined ? json.result : json
    } catch (e) {
      if (e instanceof BridgeError) throw e
      if (e && (e.name === 'AbortError' || e.name === 'TimeoutError')) throw new BridgeError('timeout', `bridge call ${tool} timed out`, true)
      this.active = null
      throw new BridgeError('disconnected', `bridge call ${tool} failed: ${e.message}`)
    } finally {
      clearTimeout(timer)
    }
  }

  async gameDir () {
    try {
      const inst = await this.ensure()
      return (inst && (inst.gameDir || (inst.info && inst.info.gameDir))) || null
    } catch {
      return null
    }
  }

  async info () {
    // Do not return the connect-time `/info` snapshot: `inWorld` changes when the player
    // enters or leaves a world. Re-probe the already-attached bridge so callers such as
    // `zff-client status` and the plugin environment gate see the live state.
    let inst = this.active
    if (inst && inst.base) {
      try {
        inst = await this.probe(inst)
        this.active = inst
      } catch { /* fall through to the cached snapshot */ }
    } else {
      inst = await this.ensure()
    }
    return { ...inst.info, port: inst.port, instanceFile: inst._file || inst.path || null }
  }

  async job (jobId) {
    const inst = await this.ensure()
    const res = await fetch(`${inst.base}/jobs/${encodeURIComponent(jobId)}`, {
      headers: { Authorization: `Bearer ${inst.token}` },
      signal: AbortSignal.timeout(10_000),
    })
    if (res.status === 404) throw new BridgeError('internal', 'unknown job id')
    if (res.status !== 200) throw new BridgeError('disconnected', `bridge returned HTTP ${res.status}`)
    const json = await res.json()
    const job = json.job || json
    if (job && ['done', 'failed', 'cancelled'].includes(job.state)) this.activeJobs.delete(jobId)
    const cutoff = Date.now() - 30 * 60_000
    for (const [id, meta] of this.activeJobs) {
      if (meta.at < cutoff) this.activeJobs.delete(id)
    }
    return job
  }

  async cancel (jobId) {
    this.activeJobs.delete(jobId)
    const inst = await this.ensure()
    const res = await fetch(`${inst.base}/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${inst.token}` },
      signal: AbortSignal.timeout(15_000),
    })
    if (res.status === 404) throw new BridgeError('internal', 'unknown job id')
    if (res.status !== 200) throw new BridgeError('disconnected', `bridge returned HTTP ${res.status}`)
    const json = await res.json()
    return json.job || json
  }

  async cancelActiveJobs (reason = 'cancel') {
    const ids = [...this.activeJobs.keys()]
    this.activeJobs.clear()
    let cancelled = 0
    for (const id of ids) {
      try {
        await this.cancel(id)
        cancelled++
      } catch { /* best effort: the job may already be gone */ }
    }
    return { reason, tracked: ids.length, cancelled, jobIds: ids }
  }

  /** Attach the instance given on the command line (if any) before the first call. */
  async initialize () {
    if (this._manual && !this.pinned) {
      await this.attach({ instanceFile: this._manual.instanceFile, tokenFile: this._manual.tokenFile })
    }
  }
}

/** Human-friendly id: file stem, port, username or explicit "id" field. */
export function instanceMatches (inst, id) {
  if (!id) return false
  const raw = String(id).trim()
  if (!raw) return false
  const lower = raw.toLowerCase()
  const fileStem = inst.file ? path.basename(String(inst.file), '.json')
    : (inst.path ? path.basename(String(inst.path), '.json') : null)
  return [inst.id, fileStem, inst.file, inst.path, String(inst.port), inst.username, inst.account]
    .filter((x) => x != null && x !== '')
    .some((x) => String(x).toLowerCase() === lower || trimSlash(String(x)).toLowerCase() === trimSlash(lower))
    || (inst.path && path.resolve(String(inst.path)).toLowerCase() === path.resolve(raw).toLowerCase())
}

/**
 * CLI selection policy (docs/ph10/10-M0-cli-client.md §4.2):
 *   1. explicit --instance
 *   2. configured playerName match (if any)
 *   3. exactly one inWorld client
 *   4. exactly one live client
 *   otherwise multiple_instances (exit 2, caller shows candidates).
 */
export function selectInstance (instances, { instanceId = null, playerName = null } = {}) {
  const all = Array.isArray(instances) ? instances : []
  // A registration can be fresh while the bridge itself is gone (client crashed). /info is the
  // only proof of life, so `reachable === false` is not selectable.
  const live = all.filter((x) => x && x.live !== false && x.reachable !== false)
  if (!live.length) return { ok: false, reason: 'not_connected', message: 'no live Minecraft bridge registration', candidates: all }
  if (instanceId) {
    const hits = live.filter((x) => instanceMatches(x, instanceId))
    if (hits.length === 1) return { ok: true, instance: hits[0], candidates: live }
    if (hits.length > 1) return { ok: false, reason: 'ambiguous_instance', message: `--instance "${instanceId}" matched ${hits.length} clients`, candidates: hits }
    return { ok: false, reason: 'instance_not_found', message: `no live client matches --instance "${instanceId}"`, candidates: live }
  }
  if (playerName) {
    const wanted = String(playerName).toLowerCase()
    const hits = live.filter((x) => x.username && String(x.username).toLowerCase() === wanted)
    if (hits.length === 1) return { ok: true, instance: hits[0], candidates: live }
    if (hits.length > 1) return { ok: false, reason: 'ambiguous_instance', message: `playerName "${playerName}" matched ${hits.length} clients`, candidates: hits }
  }
  const inWorld = live.filter((x) => x.inWorld === true)
  if (inWorld.length === 1) return { ok: true, instance: inWorld[0], candidates: live }
  if (inWorld.length > 1) return { ok: false, reason: 'multiple_instances', message: `${inWorld.length} clients are in a world; pass --instance`, candidates: live }
  if (live.length === 1) return { ok: true, instance: live[0], candidates: live }
  return { ok: false, reason: 'multiple_instances', message: `${live.length} live clients (none in world); pass --instance`, candidates: live }
}
