/**
 * HeadlessMC MCP launcher backend.
 *
 * HMC runs the actual Java game as its child. We keep HMC as a direct child of
 * this client and kill the whole process tree on stop/exit, so the game cannot
 * outlive the client. No heartbeats are involved.
 */
import { spawn } from 'node:child_process'
import path from 'node:path'

function envFor (hmcHome, { localAppData = null, tempDir = null } = {}) {
  const home = path.resolve(hmcHome)
  const local = localAppData ? path.resolve(localAppData) : path.join(home, 'Local')
  const temp = tempDir ? path.resolve(tempDir) : path.join(home, 'Temp')
  return {
    ...process.env,
    APPDATA: path.join(home, 'Roaming'),
    LOCALAPPDATA: local,
    TEMP: temp,
    TMP: temp,
  }
}

export class HmcLauncher {
  constructor ({ exe, home, localAppData = null, tempDir = null, onExit = null } = {}) {
    this.exe = exe
    this.home = home
    this.localAppData = localAppData
    this.tempDir = tempDir
    this.onExit = onExit
    this.child = null
    this.buf = ''
    this.seq = 0
    this.pending = new Map()
  }

  async start () {
    if (this.child && !this.child.killed) return
    const child = spawn(this.exe, [], { cwd: path.dirname(this.exe), env: envFor(this.home, { localAppData: this.localAppData, tempDir: this.tempDir }), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    this.child = child
    child.stdout.on('data', (d) => this._data(d))
    child.stderr.on('data', () => { /* HMC diagnostics are noisy; keep out of protocol */ })
    child.on('exit', (code, signal) => {
      this.child = null
      for (const { reject } of this.pending.values()) reject(new Error(`hmc exited (${code ?? signal})`))
      this.pending.clear()
      try { this.onExit?.({ code, signal }) } catch { /* ignore */ }
    })
    await this._request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'zff-client', version: '0.1.0' },
    })
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }) + '\n')
  }

  _data (d) {
    this.buf += d.toString()
    let i
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim()
      this.buf = this.buf.slice(i + 1)
      if (!line) continue
      let msg
      try { msg = JSON.parse(line) } catch { continue }
      if (msg.id != null && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)))
        else p.resolve(msg.result)
      }
    }
  }

  _request (method, params = {}, timeoutMs = 600_000) {
    const id = ++this.seq
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`hmc ${method} timeout`)) }, timeoutMs)
      timer.unref?.()
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v) },
        reject: (e) => { clearTimeout(timer); reject(e) },
      })
      this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  }

  _profileGameDir (profile) {
    if (!profile || !this.home) return null
    const f = path.join(this.home, 'Roaming', 'headlessmc', 'profiles', `${profile}.json`)
    try {
      const j = JSON.parse(fs.readFileSync(f, 'utf8'))
      const raw = String(j.path || '')
      if (!raw) return null
      return raw.startsWith('file:') ? fileURLToPath(raw) : path.resolve(raw)
    } catch { return null }
  }

  async launch ({ profile, headless = true, account = null, timeoutSeconds = 600, server = null, jvmArgs = null } = {}) {
    // HMC's launch_client schema has no username field. Silently launching as "Offline"
    // when the caller asked for another name is worse than a clear error: PCL/DeepSeekDSH
    // must use the java provider, where username is injected.
    if (account && account.mode !== 'official' && account.username && account.username !== 'Offline') {
      const err = new Error(`hmc_username_unsupported: HMC offline clients always use "Offline"; use --provider java for ${account.username}`)
      err.code = 'hmc_username_unsupported'
      throw err
    }
    if (headless) {
      const gameDir = this._profileGameDir(profile)
      if (gameDir) {
        let names = []
        try { names = fs.readdirSync(path.join(gameDir, 'mods')) } catch { /* no mods dir */ }
        if (names.some((n) => /sodium|iris/i.test(n))) {
          const err = new Error('hmc_sodium_lwjgl_incompatible: this HMC profile has Sodium/Iris; HMC headless patches LWJGL and cannot run it. Use --provider java.')
          err.code = 'hmc_sodium_lwjgl_incompatible'
          throw err
        }
      }
    }
    await this.start()
    const r = await this._request('tools/call', {
      name: 'launch_client',
      arguments: {
        profile,
        headless: headless === true,
        offline: account?.mode !== 'official',
        ...(server ? { server } : {}),
        ...(jvmArgs ? { jvmArgs } : {}),
        timeoutSeconds,
      },
    }, (timeoutSeconds + 60) * 1000)
    const text = (r?.content || []).map((c) => c.text).filter(Boolean).join('\n')
    return { provider: 'hmc', text, pid: this.child?.pid ?? null }
  }

  async stop () {
    if (!this.child) return { ok: true, stopped: false }
    const pid = this.child.pid
    this.child.kill()
    return { ok: true, stopped: true, pid }
  }
}
