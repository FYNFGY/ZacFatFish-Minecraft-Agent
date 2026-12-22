#!/usr/bin/env node
/**
 * 2026-11-02 minimal HTTP smoke test (the old file was damaged by an encoding edit).
 * Exercises the plugin's /api/zff-mc routes without a real DSH/Minecraft.
 */
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const { createZffPlugin } = await import(pathToFileURL('D:/mc/ZFF MC Agent Development/development/src/src/plugin/zff-mc/index.js').href)
let pass = 0
let fail = 0
const ok = (name, cond, detail) => {
  if (cond) { pass++; console.log('  ok    ' + name) } else { fail++; console.log('  FAIL  ' + name + (detail === undefined ? '' : '  ' + JSON.stringify(detail))) }
}

const home = mkdtempSync(join(tmpdir(), 'zff-api-'))
mkdirSync(join(home, 'zff-mc', 'prompts'), { recursive: true })
writeFileSync(join(home, 'zff-mc', 'prompts', 'rules.md'), '# rules\n', 'utf8')

const routes = []
const tools = { list: [], register (t) { this.list.push(t); return () => {} }, restrict () { return () => {} } }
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
  config: {
    modePresets: ['zff-mc'],
    tickMs: 600000,
    workspaceDir: home,
    offlineEnv: false,
    clientOnly: false,
  },
  fetchImpl: async () => { throw new Error('offline') },
  spawnImpl: () => ({ pid: 1, unref () {} }),
  pkgRoot: 'D:/mc/ZFF MC Agent Development/development/src/src/plugin/zff-mc/defaults',
  logger: () => {},
})
plugin.start()

function call ({ method = 'GET', url, body = null, headers = {} }) {
  const route = routes.find((r) => r.path === '/api/zff-mc' && r.kind === 'prefix')
  if (!route) throw new Error('route not registered')
  const chunks = body == null ? [] : [Buffer.from(JSON.stringify(body)) ]
  const req = {
    method, url, headers: { host: '127.0.0.1:55756', 'content-type': 'application/json', ...headers },
    on (ev, fn) { if (ev === 'data') for (const c of chunks) fn(c); if (ev === 'end') fn(); return req },
  }
  const out = { status: 0, headers: {}, body: '' }
  const res = {
    setHeader (k, v) { out.headers[k.toLowerCase()] = v },
    writeHead (s, h) { out.status = s; if (h) for (const [k, v] of Object.entries(h)) out.headers[k.toLowerCase()] = v },
    end (s) { out.body += s == null ? '' : String(s) },
  }
  route.handler(req, res)
  return new Promise((resolve) => setTimeout(() => {
    let json = null
    try { json = JSON.parse(out.body) } catch { /* text */ }
    resolve({ ...out, json })
  }, 1500))
}

const mcp = await call({ url: '/api/zff-mc/tools' })
ok('GET /mcp ok', mcp.status === 200 && mcp.json?.ok === true, mcp.status)
ok('GET /mcp running=false', mcp.json?.status?.running === false)
const team = await call({ url: '/api/zff-mc/team' })
ok('GET /team ok', team.status === 200 && team.json?.ok === true)
ok('GET /team two rows', (team.json?.rows ?? []).length === 2, (team.json?.rows ?? []).map((r) => r.role))
const settings = await call({ url: '/api/zff-mc/settings' })
ok('GET /settings ok', settings.status === 200 && settings.json?.ok !== false)
const prompts = await call({ url: '/api/zff-mc/prompts' })
ok('GET /prompts ok', prompts.status === 200 && prompts.json?.ok !== false)
const nope = await call({ url: '/api/zff-mc/nope' })
ok('unknown route 404', nope.status === 404, nope.status)
const forged = await call({ url: '/api/zff-mc/team', headers: { host: 'evil.example.com' } })
ok('non-loopback host 403', forged.status === 403, forged.status)
ok('registers 8 plugin tools', tools.list.filter((t) => String(t.name).startsWith('zff_') && !String(t.name).startsWith('zff__')).length === 8 && tools.list.some((t) => t.name === 'zff_client'), tools.list.map((t) => t.name))
ok('registers 140 game+root tools', tools.list.filter((t) => String(t.name).startsWith('zff__')).length === 140, tools.list.length)

console.log(`\n${pass}/${pass + fail} checks passed`)
if (fail) process.exit(1)
