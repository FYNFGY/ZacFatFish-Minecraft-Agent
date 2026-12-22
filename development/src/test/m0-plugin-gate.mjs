#!/usr/bin/env node
/**
 * M0-05 — plugin UI/gate wiring: GET /api/zff-mc/tools and POST /api/zff-mc/run must use
 * `zff-mc clients --json`, never start a server/daemon.
 *
 * Uses a fake spawn that emits deterministic CLI JSON (no real child process).
 */
import { EventEmitter } from 'node:events'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const { createZffPlugin } = await import(pathToFileURL('D:/mc/ZFF MC Agent Development/development/src/src/plugin/zff-mc/index.js').href)

let pass = 0
let fail = 0
const ok = (name, cond, detail) => {
  if (cond) { pass++; console.log('  ok    ' + name) } else { fail++; console.log('  FAIL  ' + name + (detail === undefined ? '' : '  ' + JSON.stringify(detail))) }
}

let cliMode = 'connected'
const spawnCalls = []
function fakeSpawn (file, args) {
  spawnCalls.push({ file, args: [...args] })
  const child = new EventEmitter()
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.kill = () => {}
  child.unref = () => {}
  const isClients = args.includes('clients')
  const isStatus = args.includes('status')
  let code = 0
  let body = null
  if (isClients) {
    if (cliMode === 'connected') {
      body = {
        ok: true, count: 1,
        clients: [{ id: 'inst', port: 55555, username: 'ParityBot', account: 'ParityBot', inWorld: true, reachable: true, live: true, gameDir: 'D:\\game' }],
        selected: { id: 'inst', port: 55555, username: 'ParityBot', inWorld: true },
        selection: { ok: true },
      }
    } else {
      code = 2
      body = { ok: false, count: 0, clients: [], selected: null, selection: { ok: false, reason: 'not_connected', message: 'no live Minecraft bridge registration' }, error: 'not_connected' }
    }
  } else if (isStatus) {
    body = { ok: true, connected: cliMode === 'connected', count: cliMode === 'connected' ? 1 : 0, clients: [], selected: null, tools: 135 }
  } else {
    code = 3
    body = { ok: false, error: 'unexpected_cli_call', args }
  }
  setImmediate(() => {
    child.stdout.emit('data', JSON.stringify(body) + '\n')
    child.emit('close', code)
  })
  return child
}

const home = mkdtempSync(join(tmpdir(), 'zff-gate-'))
const ws = join(home, 'workspace')
mkdirSync(join(ws, 'runtime'), { recursive: true })
mkdirSync(join(home, 'zff-mc'), { recursive: true })

const registered = []
const tools = { register (t) { registered.push(t); return () => {} }, guard () { return () => {} }, restrict () { return () => {} } }
const routes = []
const webServer = { register (r) { routes.push(r); return () => {} } }
const ctx = {
  get (k) {
    if (k === 'dshHomePath') return home
    if (k === 'tools') return tools
    if (k === 'webServer') return webServer
    if (k === 'agents') return { get: () => null, list: () => [] }
    return undefined
  },
  on () { return () => {} },
  effect () { return () => {} },
  logger: { info: () => {}, warn: () => {}, error: () => {} },
}

const plugin = createZffPlugin({
  ctx,
  config: { modePresets: ['zff-mc'], tickMs: 600000, workspaceDir: ws, offlineEnv: false, clientOnly: false },
  fetchImpl: async () => { throw new Error('offline') },
  spawnImpl: fakeSpawn,
  pkgRoot: 'D:/mc/ZFF MC Agent Development/development/src/src/plugin/zff-mc/defaults',
  logger: () => {},
})
plugin.start()

function call ({ method = 'GET', url, body = null }) {
  const route = routes.find((r) => r.path === '/api/zff-mc' && r.kind === 'prefix')
  if (!route) throw new Error('route not registered')
  const chunks = body == null ? [] : [Buffer.from(JSON.stringify(body))]
  const req = {
    method, url, headers: { host: '127.0.0.1:55756', 'content-type': 'application/json' },
    on (ev, fn) { if (ev === 'data') for (const c of chunks) fn(c); if (ev === 'end') fn(); return req },
  }
  const out = { status: 0, body: '' }
  const res = {
    setHeader () {},
    writeHead (s) { out.status = s },
    end (s) { out.body += s == null ? '' : String(s) },
  }
  route.handler(req, res)
  return new Promise((resolve) => setTimeout(() => {
    let json = null
    try { json = JSON.parse(out.body) } catch { /* text */ }
    resolve({ ...out, json })
  }, 10))
}

const mcp = await call({ url: '/api/zff-mc/tools' })
ok('GET /mcp ok', mcp.status === 200 && mcp.json?.ok === true, mcp.status)
ok('GET /mcp uses CLI', mcp.json?.status?.cli === true && mcp.json?.status?.source === 'cli', mcp.json?.status)
ok('GET /mcp connected=true', mcp.json?.status?.connected === true, mcp.json?.status?.connected)
ok('GET /mcp lists client', (mcp.json?.instances ?? []).length === 1 && mcp.json?.instances[0]?.username === 'ParityBot', mcp.json?.instances)

const run = await call({ method: 'POST', url: '/api/zff-mc/run', body: { state: 'running', sessionId: 'test-gate-session' } })
ok('POST /run connected -> ok', run.json?.ok === true && run.json?.state === 'running', run.json)
ok('POST /run did not start server', !spawnCalls.some((c) => c.args.some((a) => String(a).includes('server.js') || String(a).includes('mc-daemon'))), spawnCalls)

cliMode = 'none'
const runNone = await call({ method: 'POST', url: '/api/zff-mc/run', body: { state: 'running', sessionId: 'test-gate-session' } })
ok('POST /run no client -> ok:false', runNone.json?.ok === false, runNone.json)
ok('POST /run no client -> not_connected', runNone.json?.error === 'not_connected', runNone.json?.error)
ok('POST /run no client keeps idle', runNone.json?.state === 'idle', runNone.json?.state)

const start = await call({ method: 'POST', url: '/api/zff-mc/tools', body: { action: 'start' } })
ok('POST /mcp start -> cli_only (no server)', start.json?.ok === false && start.json?.error === 'cli_only', start.json)

ok('plugin registered 140 game+root tools', registered.filter((t) => String(t.name).startsWith('zff__')).length === 140, registered.length)
ok('no server/daemon args in spawn', !spawnCalls.some((c) => c.args.some((a) => /server\.js|mc-daemon\.mjs/.test(String(a)))), spawnCalls)

plugin.stop()
console.log(`\n${pass}/${pass + fail} checks passed`)
try {
  const fs = await import('node:fs')
  const path = await import('node:path')
  const root = 'D:/mc/ZFF MC Agent Development/development/src'
  fs.mkdirSync(path.join(root, 'evidence', 'm0'), { recursive: true })
  fs.writeFileSync(path.join(root, 'evidence', 'm0', 'plugin-gate.json'), JSON.stringify({
    ok: fail === 0,
    generatedAt: new Date().toISOString(),
    command: 'node test/m0-plugin-gate.mjs',
    pass, fail,
    spawnCalls,
    registeredGameTools: registered.filter((t) => String(t.name).startsWith('zff__')).length,
  }, null, 2), 'utf8')
} catch { /* evidence is best effort */ }
process.exit(fail ? 1 : 0)
