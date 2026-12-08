#!/usr/bin/env node
/** CLI-only plugin: one `cli` game entry; zff_client/native game tools are hidden. */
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
  if (req.url === '/v1/tools/get_state') return send(200, { ok: true, player: { x: 1, y: 64, z: 2, health: 20 }, inventory: { usedSlots: 0, freeSlots: 36, totalSlots: 36 } })
  if (req.url === '/v1/tools/mine_block') return send(200, { ok: true, jobId: 'j-test', state: 'queued' })
  if (req.url === '/v1/tools/job_status') return send(200, { ok: true, jobId: 'j-test', state: 'done' })
  if (req.url === '/v1/tools/scan_area') return send(200, { ok: true, result: { blocks: [{ x: 1, y: 2, z: 3 }] } })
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
  assert.ok(names.includes('cli'), 'CLI entry must be registered')
  assert.ok(!names.includes('zff_client'), 'zff_client must be hidden in CLI-only mode')
  assert.ok(!names.some((n) => n.startsWith('zff__')), 'must not register game/root execution tools')
  const cli = registered.find((t) => t.name === 'cli')
  const s = await cli.execute({ command: 'status' }, {})
  assert.equal(s.ok, true, JSON.stringify(s))
  assert.equal(s.result?.connected, true, JSON.stringify(s))
  const r = await cli.execute({ command: 'get_state' }, {})
  assert.equal(r.ok, true, JSON.stringify(r))
  assert.equal(r.player?.health, 20, JSON.stringify(r))
  const scanned = await cli.execute({ command: 'scan_area radius=8' }, {})
  assert.equal(scanned.ok, true, JSON.stringify(scanned))
  assert.equal(scanned.result?.blocks?.[0]?.x, 1, JSON.stringify(scanned))
  assert.equal(scanned.player?.health, 20, JSON.stringify(scanned))
  const job = await cli.execute({ command: 'mine_block 1 2 3' }, {})
  assert.equal(job.ok, true, JSON.stringify(job))
  assert.equal(job.jobId, 'j-test', JSON.stringify(job))
  assert.equal(job.state, 'queued', JSON.stringify(job))
  assert.equal(job.result, undefined, 'must not return action result')
  const polled = await cli.execute({ command: 'query_job_status jobId=j-test' }, {})
  assert.equal(polled.ok, true, JSON.stringify(polled))
  assert.equal(polled.state, 'done', JSON.stringify(polled))
  assert.equal(polled.player?.health, 20, JSON.stringify(polled))
  console.log('plugin CLI-only OK: cli entry, no zff_client/native game tools, command routes to client')
} finally {
  plugin.stop()
  await new Promise((r) => fake.close(r))
  delete process.env.ZFF_CLIENT_HOME
  fs.rmSync(tmp, { recursive: true, force: true })
}

