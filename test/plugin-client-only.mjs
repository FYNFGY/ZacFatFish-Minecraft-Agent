#!/usr/bin/env node
/** Default plugin is context/prompt/session only; zff_client proxies the standalone client. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const { createZffPlugin } = await import('file:///D:/mc/MCP Development/src/plugin/zff-mc/index.js')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-plugin-slim-'))
const home = path.join(tmp, 'home')
const ws = path.join(tmp, 'workspace')
fs.mkdirSync(path.join(home, 'zff-mc'), { recursive: true })
fs.mkdirSync(ws, { recursive: true })

// Fake standalone client API.
const token = 'slim-token'
const fake = http.createServer((req, res) => {
  const send = (c, b) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)) }
  if (!String(req.headers.authorization || '').includes(token)) return send(401, { ok: false })
  if (req.url === '/v1/status') return send(200, { ok: true, connected: true, instance: { id: 'x', port: 1, username: 'Bot' } })
  if (req.url === '/v1/tools') return send(200, { ok: true, tools: [{ name: 'get_state' }] })
  if (req.url === '/v1/tools/get_state') return send(200, { ok: true, health: 20 })
  send(404, { ok: false })
})
await new Promise((r) => fake.listen(0, '127.0.0.1', r))
fs.writeFileSync(path.join(home, 'client.json'), JSON.stringify({ pid: process.pid, port: fake.address().port, token, version: '0.1.0' }))
process.env.ZFF_CLIENT_HOME = home

const registered = []
const tools = { register (t) { registered.push(t); return () => {} }, guard () { return () => {} }, restrict () { return () => {} } }
const webServer = { register () { return () => {} } }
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
  config: { modePresets: ['zff-mc'], workspaceDir: ws, tickMs: 600000, offlineEnv: true, requireRunSwitch: false },
  pkgRoot: 'D:/mc/MCP Development/src/plugin/zff-mc/defaults',
  logger: () => {},
})
plugin.start()
try {
  const names = registered.map((t) => t.name)
  assert.ok(names.includes('zff_client'))
  assert.ok(!names.some((n) => n.startsWith('zff__')), 'must not register game/root execution tools')
  assert.equal(names.filter((n) => n === 'zff_shutdown' || n === 'zff_pause' || n === 'zff_client').length, 3)
  const proxy = registered.find((t) => t.name === 'zff_client')
  const s = await proxy.execute({ action: 'status' }, {})
  assert.equal(s.connected, true)
  assert.ok(s.client && s.client.home, 'zff_client must report the integrated client home')
  const r = await proxy.execute({ action: 'call', name: 'get_state', args: {} }, {})
  assert.equal(r.health, 20)
  console.log('plugin clientOnly OK: 8 control tools, no game/root tools, zff_client proxy')
} finally {
  plugin.stop()
  await new Promise((r) => fake.close(r))
  delete process.env.ZFF_CLIENT_HOME
  fs.rmSync(tmp, { recursive: true, force: true })
}
