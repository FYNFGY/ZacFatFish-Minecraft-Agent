#!/usr/bin/env node
/**
 * Debugger HTTP/UI/command/agent test. No browser is opened.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

import { ZffClient } from '../src/client/core/client.mjs'
import { startServer } from '../src/client/core/server.mjs'
import { startDebugServer } from '../src/client/debug/server.mjs'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-debug-'))
const stateDir = path.join(tmp, 'state')
const home = path.join(tmp, 'home')
const workspace = path.join(tmp, 'workspace')
fs.mkdirSync(path.join(stateDir, 'instances'), { recursive: true })
fs.mkdirSync(workspace, { recursive: true })
const token = 'debug-token'
const fake = http.createServer(async (req, res) => {
  const send = (c, b) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)) }
  if (req.url === '/health') return send(200, { ok: true })
  if (req.url === '/info') return send(200, { ok: true, player: 'DebugBot', inWorld: true, gameDir: workspace, bridgeVersion: '0.2.0' })
  if (req.url === '/rpc') {
    let b = ''; for await (const c of req) b += c
    const { tool } = JSON.parse(b || '{}')
    const result = tool === 'get_state'
      ? { player: { health: 20, food: 18, saturation: 5, inventory: { usedSlots: 0, freeSlots: 36 } }, world: { weather: 'clear', time: 1 } }
      : { ok: true, tool }
    return send(200, { ok: true, result })
  }
  send(404, { ok: false })
})
await new Promise((r) => fake.listen(0, '127.0.0.1', r))
const port = fake.address().port
fs.writeFileSync(path.join(stateDir, 'instances', 'debug.json'), JSON.stringify({ protocol: 1, port, token, heartbeatAt: Date.now(), gameDir: workspace, player: 'DebugBot' }))

const client = new ZffClient({ workspace, home, stateDir, sessionId: 'debug' })
let clientSrv = null
let debug = null
try {
  await client.init(); await client.connect()
  clientSrv = await startServer({ client, home, port: 0 })
  const brain = {
    configured: () => true,
    model: 'fake',
    async decide () { return { action: { finish: true, text: 'done' } } },
  }
  debug = await startDebugServer({ home, workspace, port: 0, autoStart: false, brain, open: false })
  const base = debug.url
  const homeHtml = await fetch(base + '/').then((r) => r.text())
  assert.ok(homeHtml.includes('ZFF Client Debugger'))
  await new Promise((r) => setTimeout(r, 300))
  let s = await fetch(base + '/api/state').then((r) => r.json())
  assert.equal(s.ok, true)
  assert.equal(s.status.connected, true)
  assert.equal(s.observation.observation.health, 20)
  assert.equal(s.game.running, false)

  let cmd = await fetch(base + '/api/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '/observe' }) }).then((r) => r.json())
  assert.equal(cmd.ok, true)
  assert.equal(cmd.output.observation.health, 20)

  cmd = await fetch(base + '/api/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '/tool get_state {}' }) }).then((r) => r.json())
  assert.equal(cmd.ok, true)
  assert.equal(cmd.output.health, 20)

  await fetch(base + '/api/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'walk forward' }) })
  for (let i = 0; i < 30; i++) {
    s = await fetch(base + '/api/state').then((r) => r.json())
    if (!s.agent.running) break
    await new Promise((r) => setTimeout(r, 50))
  }
  assert.equal(s.agent.running, false)
  assert.equal(s.agent.result.finish, true)
  console.log('debugger OK: UI/state/command/tool/agent')
} finally {
  try { if (debug) await debug.close() } catch { /* ignore */ }
  try { if (clientSrv) await clientSrv.close() } catch { /* ignore */ }
  try { await client.close() } catch { /* ignore */ }
  await new Promise((r) => fake.close(r))
  fs.rmSync(tmp, { recursive: true, force: true })
}
