/**
 * One game per client. The game is always a descendant of this process:
 *   - hmc  : HMC is a direct child; the Java game is HMC's child.
 *   - java : the Java game is a direct child.
 *   - exec : a generic child used by tests/custom launchers.
 * Stop/exit kills the whole tree. No game heartbeat is used for lifetime.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { HmcLauncher } from './launcher-hmc.mjs'
import { JavaLauncher } from './launcher-java.mjs'
import { killTree } from './process-tree.mjs'
import { loadAccount, publicAccount } from './accounts.mjs'

class ExecLauncher {
  constructor ({ onExit = null } = {}) { this.child = null; this.onExit = onExit }
  async launch ({ command, args = [], cwd = null, env = {}, logFile = null } = {}) {
    const out = logFile ? fs.openSync(logFile, 'a') : 'ignore'
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, windowsHide: true, detached: false, stdio: ['ignore', out, out] })
    if (logFile) { try { fs.closeSync(out) } catch { /* ignore */ } }
    this.child = child
    child.on('exit', (code, signal) => { this.child = null; try { this.onExit?.({ code, signal }) } catch { /* ignore */ } })
    await new Promise((resolve, reject) => {
      child.once('spawn', resolve)
      child.once('error', reject)
    })
    return { provider: 'exec', pid: child.pid, command }
  }
  async stop () { if (!this.child) return { ok: true, stopped: false }; const pid = this.child.pid; this.child.kill(); return { ok: true, stopped: true, pid } }
}

export class GameManager {
  constructor ({ client = null, paths, hmcExe = null, hmcHome = null, onStatus = null } = {}) {
    this.client = client
    this.paths = paths
    this.hmcExe = hmcExe || process.env.ZFF_HMC_EXE || 'D:/mc/ZFF MC Agent Development/test/test_env/tools/headlessmc-mcp/headlessmc-mcp-windows-x64.exe'
    this.hmcHome = hmcHome || process.env.ZFF_HMC_HOME || 'D:/mc/ZFF MC Agent Development/test/test_env/tools/hmc-home'
    this.active = null
    this.onStatus = onStatus
    this._exitHook = false
  }

  _installExitHook () {
    if (this._exitHook) return
    this._exitHook = true
    process.once('exit', () => {
      if (this.active?.pid) {
        try { killTree(this.active.pid) } catch { /* ignore */ }
      }
    })
  }

  status () {
    return {
      ok: true,
      running: Boolean(this.active),
      game: this.active
        ? {
            provider: this.active.provider,
            pid: this.active.pid,
            profile: this.active.profile ?? null,
            version: this.active.version ?? null,
            gameDir: this.active.gameDir ?? null,
            headless: this.active.headless === true,
            account: this.active.account ? publicAccount(this.active.account) : null,
            startedAt: this.active.startedAt,
          }
        : null,
    }
  }

  async launch (opts = {}) {
    if (this.active) {
      const e = new Error('game_already_running')
      e.code = 'game_already_running'
      throw e
    }
    const provider = String(opts.provider || 'hmc').toLowerCase()
    const account = opts.account && opts.account.username ? opts.account : loadAccount(opts)
    const headless = opts.headless !== false
    const before = new Set()
    if (this.client) {
      try { for (const i of await this.client.listInstances({ includeExpired: false })) before.add(i.port) } catch { /* ignore */ }
    }
    this._installExitHook()

    let launcher
    let handle
    if (provider === 'hmc') {
      launcher = new HmcLauncher({
        exe: opts.hmcExe || this.hmcExe,
        home: opts.hmcHome || this.hmcHome,
        localAppData: opts.hmcLocalAppData || process.env.ZFF_HMC_LOCALAPPDATA || null,
        tempDir: opts.hmcTempDir || process.env.ZFF_HMC_TEMP || null,
        onExit: (e) => this._onExit(e),
      })
      handle = await launcher.launch({ profile: opts.profile, headless, account, server: opts.server || null, jvmArgs: opts.hmcJvmArgs || null, timeoutSeconds: opts.timeoutSeconds || 600 })
    } else if (provider === 'java') {
      launcher = new JavaLauncher({ onExit: (e) => this._onExit(e) })
      handle = await launcher.launch({
        gameDir: opts.gameDir, baseDir: opts.baseDir || null, version: opts.version, account,
        javaPath: opts.javaPath || 'java', memoryMb: opts.memoryMb || 4096,
        headless, extraJvm: opts.extraJvm || [], extraGameArgs: opts.extraGameArgs || [],
        logFile: opts.logFile || path.join(this.paths.logs || this.paths.home, 'game.log'),
      })
    } else if (provider === 'exec') {
      launcher = new ExecLauncher({ onExit: (e) => this._onExit(e) })
      handle = await launcher.launch({ command: opts.command, args: opts.args, cwd: opts.cwd || opts.gameDir, env: opts.env, logFile: opts.logFile || null })
    } else {
      throw new Error(`unknown launcher provider: ${provider}`)
    }

    this.active = {
      provider, launcher, ...handle,
      pid: handle.pid,
      profile: opts.profile ?? null,
      version: opts.version ?? null,
      gameDir: opts.gameDir ?? null,
      headless,
      account,
      startedAt: Date.now(),
    }
    this.onStatus?.(this.status())

    // New Bridge builds register under <gameDir>/.mcpbridge/instances. Make discovery
    // automatic even when the caller did not pass --state-dir.
    try { this.client?.runtime?.store?.addSearchDir?.(opts.gameDir) } catch { /* optional */ }

    if (opts.connect !== false && this.client) {
      try { await this.waitAndConnect({ before, gameDir: opts.gameDir, username: account.username, timeoutMs: opts.connectTimeoutMs || 120_000 }) } catch (e) {
        if (this.active) this.active.connectError = e.message
      }
    }
    return this.status()
  }

  async waitAndConnect ({ before, gameDir = null, username = null, timeoutMs = 120_000 } = {}) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (!this.active) throw new Error('game_exited_before_connect')
      const list = await this.client.listInstances({ includeExpired: false })
      const fresh = list.filter((i) => !before?.has(i.port) && !i.occupied)
      const pick = fresh.find((i) => (gameDir && i.gameDir && path.resolve(i.gameDir) === path.resolve(gameDir)) || username)
        || fresh[0]
      if (pick) {
        await this.client.connect(pick.id)
        return this.client.status()
      }
      await new Promise((r) => setTimeout(r, 1000))
    }
    throw new Error('connect_timeout')
  }

  _onExit (e) {
    this.active = null
    this.onStatus?.(this.status())
  }

  async stop () {
    const active = this.active
    this.active = null
    if (!active) return { ok: true, stopped: false }
    try { await active.launcher?.stop?.() } catch { /* ignore */ }
    if (active.pid) killTree(active.pid)
    this.onStatus?.(this.status())
    return { ok: true, stopped: true, pid: active.pid }
  }
}
