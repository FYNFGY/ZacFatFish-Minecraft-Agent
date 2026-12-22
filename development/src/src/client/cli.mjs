#!/usr/bin/env node
/**
 * zff-client CLI. Standalone: no DSH required.
 */
import fs from 'node:fs'

import { ZffClient } from './core/client.mjs'
import { startServer } from './core/server.mjs'
import { clientHome } from './core/paths.mjs'
import { ClientApi } from './sdk.mjs'
import { beginDeviceCode, completeDeviceCode, saveAccount, loadAccounts } from './core/microsoft-auth.mjs'

const argv = process.argv.slice(2)
const cmd = argv[0] || 'help'
const opt = (name, d = null) => {
  const i = argv.indexOf(name)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : d
}
const flag = (name) => argv.includes(name)
const jsonOut = flag('--json')
const fullOut = flag('--full')
const workspace = opt('--workspace', process.cwd())
const home = opt('--home', clientHome())
const stateDir = opt('--state-dir', undefined)
const accountsFile = `${home}/accounts.json`

/** Keep the action result/vitals small: the full observation is still available with --full. */
function compactPayload (v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return v
  const out = { ...v }
  for (const key of ['observation', 'scanSurface', 'reachability', 'entities']) {
    if (key === 'entities' && ['query_entities', 'entity_query', 'query'].includes(v.tool)) continue
    delete out[key]
  }
  if (out.result && typeof out.result === 'object' && !Array.isArray(out.result)) {
    out.result = { ...out.result }
    for (const key of ['observation', 'scanSurface', 'reachability', 'entities', 'world']) {
      if (v.tool === 'get_state' || key !== 'entities') delete out.result[key]
    }
  }
  return out
}

const print = (v) => {
  const shown = fullOut ? v : compactPayload(v)
  console.log(jsonOut ? JSON.stringify(shown, null, 2) : (typeof shown === 'string' ? shown : JSON.stringify(shown, null, 2)))
}

function make () {
  return new ZffClient({ workspace, home, stateDir })
}

async function withApiOrOneShot (fn, fallback) {
  try {
    const api = new ClientApi({ home })
    await api.status()
    return await fn(api)
  } catch (e) {
    if (e?.code !== 'client_not_running') throw e
    return await oneShot(fallback)
  }
}

async function oneShot (fn) {
  const c = make()
  try {
    await c.init()
    return await fn(c)
  } finally {
    await c.close()
  }
}

async function waitClientTask (client, task, timeoutMs = 300_000) {
  const taskId = task?.taskId || task?.id || task?.result?.taskId
  if (!taskId) return task
  const started = Date.now()
  let last = task
  while (Date.now() - started < timeoutMs) {
    last = await client.task(taskId)
    if (['done', 'failed', 'cancelled'].includes(last?.state)) return last
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`script task ${taskId} did not finish within ${Math.round(timeoutMs / 1000)}s`)
}

async function main () {
  if (cmd === '--') {
    const { runInteractive } = await import('./interactive.mjs')
    await runInteractive({ home, workspace, stateDir, json: jsonOut, autoConnect: !flag('--no-connect') })
    return
  }

  if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.log(`zff-client <command>

  -- [--json]                   interactive long-lived shell (WSL-like)
  serve [--port N]              start local API (other agents use SDK/HTTP)
  status                        show client status
  instances [--all]             list Bridge instances + lease occupancy
  connect [id]                  claim an instance and connect
  tools                         list available tools (mod-gated)
  mods                          installed mod versions + active zpck packages
  packages                      installed zpck packages
  install <file.zpck>           install/import a zpck package
  call <tool> [--args JSON | --args-file FILE] [--no-wait] [--timeout N] [--full]
                                call a tool (auto-connects if needed); default compact, --full includes observation
  observe                       return latest observation
  tasks                         list tasks
  task <id>                     task status
  wait [--seconds N]            blocking wait_event (<=30s)
  script <file|-> [--timeout N] run transaction script
  surface-route [--execute] [--radius 64] [--timeout 180] [--no-wait]
                                dry-run or run the built-in surface escape script
  login                         official Microsoft device-code login
  accounts                      list stored accounts
  launch [--provider hmc|java] [--profile P] [--version V] [--game-dir INSTANCE] [--base-dir ROOT] [--server ADDR] [--headed|--headless] [--official|--offline] [--username NAME]
  game                          show launcher/game status
  stop                          stop the game owned by this client
  shutdown                      stop the running serve process

Global: --workspace DIR --home DIR --state-dir DIR --json`)
    return
  }

  if (cmd === 'serve') {
    const c = make()
    await c.init()
    const srv = await startServer({
      client: c,
      home,
      port: Number(opt('--port', 0)) || 0,
      onShutdown: () => { void stop() },
    })
    const stop = async () => {
      try { await srv.close() } catch { /* ignore */ }
      try { await c.close() } catch { /* ignore */ }
      process.exit(0)
    }
    process.on('SIGINT', () => { void stop() })
    process.on('SIGTERM', () => { void stop() })
    print({ ok: true, ...srv.endpoint, token: undefined, tokenFile: `${home}/api-token` })
    return
  }

  if (cmd === 'login') {
    const dc = await beginDeviceCode()
    console.log(dc.message || `Open ${dc.verificationUri} and enter ${dc.userCode}`)
    const account = await completeDeviceCode({ deviceCode: dc.deviceCode, interval: dc.interval, expiresIn: dc.expiresIn })
    const r = saveAccount(accountsFile, account)
    print({ ok: true, account: { username: account.username, uuid: account.uuid, mode: account.mode }, accounts: r.accounts })
    return
  }

  if (cmd === 'accounts') {
    print({ ok: true, accounts: loadAccounts(accountsFile).map((a) => ({ username: a.username, uuid: a.uuid, mode: a.mode, expiresAt: a.expiresAt || null })) })
    return
  }

  if (cmd === 'launch') {
    const api = new ClientApi({ home })
    const stored = opt('--account')
      ? loadAccounts(accountsFile).find((a) => a.username === opt('--account') || a.uuid === opt('--account'))
      : null
    if (opt('--account') && !stored) throw new Error(`stored account not found: ${opt('--account')}`)
    const opts = {
      provider: opt('--provider'),
      profile: opt('--profile'),
      version: opt('--version'),
      gameDir: opt('--game-dir', workspace),
      baseDir: opt('--base-dir'),
      server: opt('--server'),
      extraGameArgs: opt('--server') ? ['--quickPlayMultiplayer', opt('--server')] : [],
      headless: !flag('--headed'),
      connect: !flag('--no-connect'),
      mode: stored?.mode || (flag('--official') ? 'official' : 'offline'),
      username: opt('--username'),
      authFile: opt('--auth-file'),
      account: stored || undefined,
      javaPath: opt('--java'),
      memoryMb: Number(opt('--memory', 4096)),
      extraJvm: opt('--jvm') ? [opt('--jvm')] : [],
      hmcJvmArgs: opt('--hmc-jvm'),
    }
    if (!opts.provider) throw new Error('launch requires --provider java|hmc|exec (no implicit HMC)')
    print(await api.launchGame(opts))
    return
  }

  if (cmd === 'game') {
    try { print(await new ClientApi({ home }).game()) } catch { print(await oneShot((c) => c.gameStatus())) }
    return
  }

  if (cmd === 'stop') {
    print(await new ClientApi({ home }).stopGame())
    return
  }

  if (cmd === 'shutdown') {
    print(await new ClientApi({ home }).shutdown())
    return
  }

  if (cmd === 'status') {
    try { print(await new ClientApi({ home }).status()) } catch { print(await oneShot((c) => c.statusLive())) }
    return
  }

  if (cmd === 'instances') {
    print(await oneShot(async (c) => ({ ok: true, instances: await c.listInstances({ includeExpired: flag('--all') }) })))
    return
  }

  if (cmd === 'connect') {
    print(await oneShot(async (c) => c.connect(argv[1] && !argv[1].startsWith('--') ? argv[1] : opt('--instance'))))
    return
  }

  if (cmd === 'tools') {
    print(await withApiOrOneShot(async (api) => api.tools(), async (c) => { await c.init(); return { ok: true, tools: c.listTools() } }))
    return
  }

  if (cmd === 'mods' || cmd === 'packages') {
    try {
      const api = new ClientApi({ home })
      print(cmd === 'mods' ? await api.mods() : await api.packages())
    } catch (e) {
      if (e.code !== 'client_not_running' && e.status !== 0) throw e
      print(await oneShot((c) => c.modInfo()))
    }
    return
  }

  if (cmd === 'install') {
    const file = argv[1]
    if (!file) throw new Error('install needs a .zpck path')
    try {
      print(await new ClientApi({ home }).installPackage(file))
    } catch (e) {
      if (e.code !== 'client_not_running' && e.status !== 0) throw e
      print(await oneShot((c) => c.installPackage(file)))
    }
    return
  }

  if (cmd === 'call') {
    const name = argv[1]
    if (!name) throw new Error('call needs a tool name')
    let args = {}
    const raw = opt('--args')
    const rawFile = opt('--args-file')
    if (raw && rawFile) throw new Error('use either --args or --args-file')
    if (rawFile) args = JSON.parse(fs.readFileSync(rawFile, 'utf8').replace(/^\uFEFF/, ''))
    else if (raw) args = JSON.parse(raw)
    try {
      const api = new ClientApi({ home })
      await api.status()
      const { waitFor } = await import('./interactive.mjs')
      const first = await api.call(name, args)
      print(await waitFor(api, first, {
        wait: !flag('--no-wait'),
        timeoutMs: Number(opt('--timeout', 180)) * 1000,
      }))
    } catch (e) {
      if (e?.code !== 'client_not_running') throw e
      print(await oneShot(async (c) => {
        await c.init()
        if (!c.active) await c.connect(opt('--instance'))
        return c.call(name, args)
      }))
    }
    return
  }

  if (cmd === 'observe' || cmd === 'tasks' || cmd === 'task') {
    print(await withApiOrOneShot(async (api) => {
      if (cmd === 'observe') return api.observe()
      if (cmd === 'tasks') return api.tasks()
      return api.task(argv[1])
    }, async (c) => {
      await c.init()
      if (!c.active) await c.connect(opt('--instance'))
      if (cmd === 'observe') return c.observe()
      if (cmd === 'tasks') return c.taskList()
      return c.task(argv[1])
    }))
    return
  }

  if (cmd === 'wait') {
    const seconds = Number(opt('--seconds', 10))
    print(await withApiOrOneShot(async (api) => api.waitEvent({ timeoutSeconds: seconds }), async (c) => {
      await c.init()
      if (!c.active) await c.connect(opt('--instance'))
      return c.waitEvent({ timeoutSeconds: seconds })
    }))
    return
  }

  if (cmd === 'surface-route' || cmd === 'surface_route' || cmd === 'surface') {
    const scriptUrl = new URL('./scripts/surface-route.js', import.meta.url)
    let source = fs.readFileSync(scriptUrl, 'utf8')
    const radius = Math.max(1, Math.min(64, Number(opt('--radius', 64)) || 64))
    const pathTimeout = Math.max(10, Math.min(600, Number(opt('--timeout', 180)) || 180))
    source = source
      .replace('const SEARCH_RADIUS = 64', `const SEARCH_RADIUS = ${radius}`)
      .replace('const PATH_TIMEOUT_MS = 180_000', `const PATH_TIMEOUT_MS = ${pathTimeout * 1000}`)
    if (flag('--execute')) source = source.replace('const DRY_RUN = true', 'const DRY_RUN = false')
    print(await oneShot(async (c) => {
      await c.init()
      if (!c.active) await c.connect(opt('--instance'))
      const task = await c.runScript(source, { timeoutMs: pathTimeout * 1000 + 60_000 })
      return flag('--no-wait') ? task : await waitClientTask(c, task, pathTimeout * 1000 + 90_000)
    }))
    return
  }

  if (cmd === 'script') {
    const src = argv[1]
    if (!src) throw new Error('script needs a file or -')
    const source = src === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(src, 'utf8')
    print(await oneShot(async (c) => {
      await c.init()
      if (!c.active) await c.connect(opt('--instance'))
      return c.runScript(source, { timeoutMs: Number(opt('--timeout', 60_000)) })
    }))
    return
  }

  throw new Error(`unknown command: ${cmd}`)
}

main().catch((e) => {
  console.error(JSON.stringify({ ok: false, error: e?.code || 'error', message: e?.message || String(e) }))
  process.exit(1)
})
