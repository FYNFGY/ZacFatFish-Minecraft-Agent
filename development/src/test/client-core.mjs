#!/usr/bin/env node
/**
 * Standalone client core test with a fake Bridge HTTP server.
 * Covers discovery, lease conflict, connection, call envelope, task/job, HTTP SDK.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

import { ZffClient } from '../src/client/core/client.mjs'
import { startServer } from '../src/client/core/server.mjs'
import { ClientApi, discover } from '../src/client/sdk.mjs'
import { BridgeClient } from '../src/client/core/engine.mjs'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-client-'))
const stateDir = path.join(tmp, 'state')
const home = path.join(tmp, 'home')
const workspace = path.join(tmp, 'workspace')
fs.mkdirSync(path.join(stateDir, 'instances'), { recursive: true })
fs.mkdirSync(workspace, { recursive: true })
const token = 'test-token-123'
let bridgeInWorld = true

const fake = http.createServer(async (req, res) => {
  const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
  if (req.url === '/health') return send(200, { ok: true })
  if (req.url === '/info') {
    return send(200, {
      ok: true, player: 'FakePlayer', account: 'Offline', inWorld: bridgeInWorld,
      gameDir: workspace, bridgeVersion: '0.2.0', mcVersion: '1.21.1', loader: 'NeoForge',
      mods: { create: true, jei: true, xaerominimap: false },
      modVersions: { create: '6.0.1', jei: '19.1.0' },
    })
  }
  if (req.url === '/rpc') {
    let body = ''
    for await (const c of req) body += c
    const { tool } = JSON.parse(body || '{}')
    const result = (() => {
      if (tool === 'get_state') return { player: { health: 20, food: 18, saturation: 5, inventory: { usedSlots: 1, freeSlots: 35 } }, world: { weather: 'clear', time: 1200 } }
      if (tool === 'env_info' || tool === 'query_env_info') return { weather: 'clear', gameTime: 1200 }
      if (tool === 'scan_surface') return { surface: [] }
      if (tool === 'query_entities') return { entities: [] }
      if (tool === 'inventory_slots') return { slots: [{ id: 'stone', count: 2 }], selected: 0 }
      if (tool === 'local_terrain') return { grid: ['o'] }
      if (tool === 'path_to') return { jobId: 'job-1', state: 'running', tool: 'path_to' }
      if (tool === 'job_cancel') return { ok: true, jobId: 'job-1' }
      if (tool === 'wait_events') return { events: [] }
      return { ok: true, tool }
    })()
    return send(200, { ok: true, result })
  }
  send(404, { ok: false })
})
await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve))
const port = fake.address().port
fs.writeFileSync(path.join(stateDir, 'instances', 'fake.json'), JSON.stringify({
  protocol: 1, port, token, heartbeatAt: Date.now(),
  bridgeVersion: '0.2.0', mcVersion: '1.21.1', loader: 'NeoForge', gameDir: workspace, player: 'FakePlayer',
}))

// New Bridge writes to <gameDir>/.mcpbridge/instances; the client must discover it
// without requiring the user to pass --state-dir.
const extraBridge = new BridgeClient({ stateDir: path.join(tmp, 'empty-state') })
extraBridge.addSearchDir(path.join(workspace, '.mcpbridge'))
fs.mkdirSync(path.join(workspace, '.mcpbridge', 'instances'), { recursive: true })
fs.copyFileSync(path.join(stateDir, 'instances', 'fake.json'), path.join(workspace, '.mcpbridge', 'instances', 'extra.json'))
const extraFound = await extraBridge.listInstances(false)
assert.equal(extraFound.length, 1)
assert.ok(extraFound[0].gameDir === workspace)

const a = new ZffClient({ workspace, home, stateDir, sessionId: 'a' })
const b = new ZffClient({ workspace, home, stateDir, sessionId: 'b' })
let server = null
try {
  await a.init()
  const list = await a.listInstances({ includeExpired: false })
  assert.equal(list.length, 1)
  assert.equal(list[0].occupied, false)
  await a.connect()
  assert.equal(a.status().connected, true)
  // status() is a connect-time snapshot; statusLive() must follow the bridge into/out of a world.
  bridgeInWorld = false
  assert.equal(a.status().instance.inWorld, true)
  assert.equal((await a.statusLive()).instance.inWorld, false)
  bridgeInWorld = true
  assert.equal((await a.statusLive()).instance.inWorld, true)
  const names = a.listTools().map((t) => t.name)
  assert.ok(names.includes('create_action'))
  assert.ok(!names.includes('query_xaero_map'))
  a.packages.setMods({ create: '5.0.0', jei: '19.1.0' })
  assert.ok(!a.listTools().map((t) => t.name).includes('create_action'))
  a.packages.setMods(a.modVersions)

  const s = await a.call('get_state')
  assert.equal(s.ok, true)
  assert.equal(s.health, 20)
  assert.equal(s.food, 18)
  assert.ok(s.taskId)
  assert.equal(s.observation.weather, 'clear')

  const installed = await a.installPackage('D:/mc/ZFF MC Agent Development/development/src/src/client/zpck/create+6.0.0.zpck', { force: true })
  assert.equal(installed.ok, true)
  assert.ok(a.modInfo().packages.packages.some((p) => p.id === 'create'))

  const p = await a.call('path_to', { x: 1, y: 2, z: 3 })
  assert.equal(p.jobId, 'job-1')
  assert.ok(p.taskId)

  // second client must not silently steal the instance
  await b.init()
  await assert.rejects(() => b.connect(), (e) => e.code === 'instance_occupied')
  assert.equal((await b.listInstances({ includeExpired: false }))[0].occupied, true)

  // HTTP API + SDK
  server = await startServer({ client: a, home, port: 0 })
  const desc = discover({ home })
  const api = new ClientApi({ endpoint: desc })
  assert.equal((await api.status()).ok, true)
  assert.ok((await api.tools()).tools.length >= 129)
  assert.equal((await api.mods()).mods.create, '6.0.1')
  assert.ok((await api.packages()).packages.some((p) => p.id === 'create'))
  const overHttp = await api.call('get_state')
  assert.equal(overHttp.health, 20)

  await a.disconnect()
  await b.connect()
  assert.equal(b.status().connected, true)
  await b.close()
  console.log('standalone client OK: discovery/lease/call/http/sdk')
} finally {
  try { if (server) await server.close() } catch { /* ignore */ }
  try { await a.close() } catch { /* ignore */ }
  try { await b.close() } catch { /* ignore */ }
  await new Promise((resolve) => fake.close(resolve))
  fs.rmSync(tmp, { recursive: true, force: true })
}
