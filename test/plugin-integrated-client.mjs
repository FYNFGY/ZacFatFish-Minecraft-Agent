#!/usr/bin/env node
/** Plugin integrated client: CLI command entry reaches a running standalone client API. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

import { createZffPlugin } from '../src/plugin/zff-mc/index.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-plugin-integrated-'))
const ws = path.join(tmp, 'ws')
const home = path.join(tmp, 'dsh')
fs.mkdirSync(ws, { recursive: true })
fs.mkdirSync(path.join(ws, '.zff-client'), { recursive: true })
fs.mkdirSync(path.join(home, 'zff-mc', 'prompts'), { recursive: true })

const token = 'integrated-token'
const fake = http.createServer((req, res) => {
  const send = (c, b) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)) }
  if (!String(req.headers.authorization || '').includes(token)) return send(401, { ok: false })
  if (req.url === '/v1/status') return send(200, { ok: true, connected: true, instance: { id: 'x', port: 1, username: 'Bot' }, tools: { game: 132 } })
  if (req.url === '/v1/tools') return send(200, { ok: true, tools: [{ name: 'get_state' }] })
  if (req.url === '/v1/tools/get_state') return send(200, { ok: true, player: { x: 1, y: 64, z: 2, health: 20 }, inventory: { usedSlots: 0, freeSlots: 36, totalSlots: 36 } })
  send(404, { ok: false })
})
await new Promise((r) => fake.listen(0, '127.0.0.1', r))
fs.writeFileSync(path.join(ws, '.zff-client', 'client.json'), JSON.stringify({ pid: process.pid, port: fake.address().port, token, version: '0.1.0' }), { flag: 'w' })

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
  effect (fn) { try { fn() } catch { /* ignore */ } return () => {} },
  logger: { info: () => {}, warn: () => {}, error: () => {} },
}
const plugin = createZffPlugin({
  ctx,
  config: { modePresets: ['zff-mc'], clientOnly: true, workspaceDir: ws, tickMs: 600000, offlineEnv: true, requireRunSwitch: false },
  logger: () => {},
})
plugin.start()
try {
  const cli = registered.find((t) => t.name === 'cli')
  assert.ok(cli, 'cli registered')
  const status = await cli.execute({ command: 'status' }, {})
  assert.equal(status.ok, true, JSON.stringify(status))
  assert.equal(status.connection?.connected, true, JSON.stringify(status))
  const state = await cli.execute({ command: 'get_state' }, {})
  assert.equal(state.ok, 1, JSON.stringify(state))
  assert.equal(Object.fromEntries(state.state).health, 20, JSON.stringify(state))
  console.log('plugin integrated client OK: cli status/get_state over client API')
} finally {
  plugin.stop()
  await new Promise((r) => fake.close(r))
  fs.rmSync(tmp, { recursive: true, force: true })
}

