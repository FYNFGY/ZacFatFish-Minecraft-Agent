#!/usr/bin/env node
/** CLI-only plugin: one `cli` game entry; zff_client/native game tools are hidden. */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const { createZffPlugin } = await import('file:///D:/mc/ZFF MC Agent Development/development/src/src/plugin/zff-mc/index.js')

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
  if (req.url === '/v1/tools/get_state') return send(200, { ok: true, player: { x: 1, y: 64, z: 2, health: 20 }, inventory: { usedSlots: 0, freeSlots: 36, totalSlots: 36 } })
  if (req.url === '/v1/tools/mine_block') return send(200, { ok: true, jobId: 'j-test', state: 'queued' })
  if (req.url === '/v1/tools/job_status') return send(200, { ok: true, jobId: 'j-test', state: 'done' })
  if (req.url === '/v1/tools/scan_area') return send(200, { ok: true, result: { blocks: [{ x: 1, y: 2, z: 3 }] } })
  if (req.url === '/v1/tools/inventory_slots') return send(200, { ok: true, slots: [{ invSlot: 0, index: 0, item: { id: 'minecraft:stone_pickaxe', count: 1, name: 'Pioche', maxDamage: 131, damage: 130, componentPreview: 'x' } }] })
  send(404, { ok: false })
})
await new Promise((r) => fake.listen(0, '127.0.0.1', r))
fs.writeFileSync(path.join(home, 'client.json'), JSON.stringify({ pid: process.pid, port: fake.address().port, token, version: '0.1.0' }))
process.env.ZFF_CLIENT_HOME = home

const registered = []
const tools = { register (t) { registered.push(t); return () => {} }, guard () { return () => {} }, restrict () { return () => {} } }
let apiRoute = null
const webServer = { register (route) { apiRoute = route; return () => {} } }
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
  pkgRoot: 'D:/mc/ZFF MC Agent Development/development/src/src/plugin/zff-mc/defaults',
  logger: () => {},
})
plugin.start()
try {
  const callApi = (method, pathName, body) => new Promise((resolve) => {
    const req = new EventEmitter()
    req.method = method
    req.url = pathName
    req.headers = { host: '127.0.0.1:1' }
    let status = 0
    let payload = ''
    const res = {
      writeHead (code) { status = code; return res },
      end (text) { payload = String(text ?? ''); resolve({ status, json: JSON.parse(payload || '{}') }); return res },
    }
    assert.ok(apiRoute?.handler, 'HTTP API route must be registered')
    apiRoute.handler(req, res)
    if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body)))
    req.emit('end')
  })
  const names = registered.map((t) => t.name)
  assert.ok(names.includes('cli'), 'CLI entry must be registered')
  assert.ok(!names.includes('zff_client'), 'zff_client must be hidden in CLI-only mode')
  assert.ok(!names.some((n) => n.startsWith('zff__')), 'must not register game/root execution tools')
  const cli = registered.find((t) => t.name === 'cli')
  const s = await cli.execute({ command: 'status' }, {})
  assert.equal(s.ok, true, JSON.stringify(s))
  assert.equal(s.connection?.connected, true, JSON.stringify(s))
  const r = await cli.execute({ command: 'get_state' }, {})
  assert.equal(r.ok, 1, JSON.stringify(r))
  assert.equal(Object.fromEntries(r.state).health, 20, JSON.stringify(r))
  const scanned = await cli.execute({ command: 'scan_area radius=8' }, {})
  assert.equal(scanned.ok, 1, JSON.stringify(scanned))
  assert.equal(scanned.result?.blocks?.[0]?.x, 1, JSON.stringify(scanned))
  assert.equal(Object.fromEntries(scanned.state).health, 20, JSON.stringify(scanned))
  const preview = await cli.execute({ command: 'component_preview index=0 scope=player' }, {})
  assert.equal(preview.ok, 1, JSON.stringify(preview))
  assert.equal(preview.result?.id, 'minecraft:stone_pickaxe', JSON.stringify(preview))
  assert.equal(preview.result?.durability, 1, JSON.stringify(preview))
  assert.equal(preview.result?.componentPreview, 'x', JSON.stringify(preview))
  const missing = await cli.execute({ command: 'component_preview' }, {})
  assert.equal(missing.ok, 0, JSON.stringify(missing))
  assert.equal(missing.error, 'missing_index', JSON.stringify(missing))
  const job = await cli.execute({ command: 'mine_block 1 2 3' }, {})
  assert.equal(job.ok, 1, JSON.stringify(job))
  assert.equal(job.jobId, 'j-test', JSON.stringify(job))
  assert.equal(job.jobState, 'queued', JSON.stringify(job))
  assert.equal(job.result, undefined, 'must not return action result')
  const polled = await cli.execute({ command: 'query_job_status jobId=j-test' }, {})
  assert.equal(polled.ok, 1, JSON.stringify(polled))
  assert.equal(polled.jobState, 'done', JSON.stringify(polled))
  assert.equal(Object.fromEntries(polled.state).health, 20, JSON.stringify(polled))
  const h0 = await callApi('GET', '/api/zff-mc/harness')
  assert.equal(h0.json.ok, true, JSON.stringify(h0.json))
  assert.equal(h0.json.enabled, false, JSON.stringify(h0.json))
  const h1 = await callApi('POST', '/api/zff-mc/harness', { enabled: true })
  assert.equal(h1.json.ok, true, JSON.stringify(h1.json))
  assert.equal(h1.json.enabled, true, JSON.stringify(h1.json))
  assert.equal(h1.json.registered, true, JSON.stringify(h1.json))
  assert.ok(registered.some((t) => t.name === 'zff__get_state'), 'native get_state must be registered')
  const nativeState = registered.find((t) => t.name === 'zff__get_state')
  const nativeOut = await nativeState.execute({}, {})
  assert.equal(nativeOut.ok, true, JSON.stringify(nativeOut))
  const h2 = await callApi('POST', '/api/zff-mc/harness', { enabled: false })
  assert.equal(h2.json.ok, true, JSON.stringify(h2.json))
  assert.equal(h2.json.enabled, false, JSON.stringify(h2.json))
  console.log('plugin CLI-only OK: cli entry, no zff_client/native game tools, command routes to client; harness toggle OK')
} finally {
  plugin.stop()
  await new Promise((r) => fake.close(r))
  delete process.env.ZFF_CLIENT_HOME
  fs.rmSync(tmp, { recursive: true, force: true })
}

