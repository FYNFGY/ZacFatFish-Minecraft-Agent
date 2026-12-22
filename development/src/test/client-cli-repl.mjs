#!/usr/bin/env node
/**
 * Persistent CLI contract: zff-client -- keeps one session, keeps task objects,
 * supports --args-file, and returns enriched state/delta on every call.
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'

const ROOT = 'D:/mc/ZFF MC Agent Development/development/src'
const NODE = process.execPath
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-cli-repl-'))
const stateDir = path.join(tmp, 'state')
const home = path.join(tmp, 'home')
const workspace = path.join(tmp, 'workspace')
fs.mkdirSync(path.join(stateDir, 'instances'), { recursive: true })
fs.mkdirSync(workspace, { recursive: true })

const fake = http.createServer(async (req, res) => {
  const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
  if (req.url === '/health') return send(200, { ok: true })
  if (req.url === '/info') {
    return send(200, {
      ok: true, player: 'FakePlayer', account: 'Offline', inWorld: true,
      gameDir: workspace, bridgeVersion: '0.2.0', mcVersion: '1.21.1', loader: 'NeoForge',
      mods: { create: false, jei: false }, modVersions: { minecraft: '1.21.1' },
    })
  }
  if (req.url === '/rpc') {
    let body = ''
    for await (const c of req) body += c
    const tool = JSON.parse(body || '{}').tool
    const result = (() => {
      if (tool === 'get_state') return { player: { health: 20, food: 18, saturation: 5, inventory: { usedSlots: 1, freeSlots: 35 } }, world: { weather: 'clear', time: 1200 } }
      if (tool === 'query_env_info') return { weather: 'clear', gameTime: 1200 }
      if (tool === 'scan_surface') return { surface: [] }
      if (tool === 'query_entities') return { entities: [] }
      if (tool === 'inventory_slots') return { slots: [{ id: 'stone', count: 2 }], selected: 0 }
      if (tool === 'local_terrain') return { grid: ['o'] }
      if (tool === 'path_to') return { jobId: 'job-repl', state: 'running', tool: 'path_to' }
      return { ok: true, tool }
    })()
    return send(200, { ok: true, result })
  }
  if (req.url.startsWith('/jobs/')) return send(404, { ok: false, error: 'no_job' })
  send(404, { ok: false })
})
await new Promise((r) => fake.listen(0, '127.0.0.1', r))
fs.writeFileSync(path.join(stateDir, 'instances', 'fake.json'), JSON.stringify({
  protocol: 1, port: fake.address().port, token: 'repl-token', heartbeatAt: Date.now(),
  bridgeVersion: '0.2.0', mcVersion: '1.21.1', loader: 'NeoForge', gameDir: workspace, player: 'FakePlayer',
}))
const argsFile = path.join(tmp, 'args.json')
fs.writeFileSync(argsFile, '\uFEFF' + JSON.stringify({ compact: true }))

const child = spawn(NODE, [
  path.join(ROOT, 'src/client/cli.mjs'), '--',
  '--home', home, '--state-dir', stateDir, '--workspace', workspace, '--json',
], { stdio: ['pipe', 'pipe', 'pipe'] })
const lines = []
readline.createInterface({ input: child.stdout }).on('line', (line) => {
  if (!line.trim()) return
  try { lines.push(JSON.parse(line)) } catch { lines.push({ raw: line }) }
})
let stderr = ''
child.stderr.on('data', (d) => { stderr += d.toString() })
const waitForLine = async (n, timeout = 8000) => {
  const start = Date.now()
  while (lines.length < n) {
    if (Date.now() - start > timeout) throw new Error(`timeout waiting line ${n}; lines=${JSON.stringify(lines)}; stderr=${stderr}`)
    await new Promise((r) => setTimeout(r, 50))
  }
  return lines[n - 1]
}
const send = (s) => child.stdin.write(s + '\n')

try {
  // auto-connect + status
  send('status')
  const s = await waitForLine(1)
  assert.equal(s.connected, true, JSON.stringify(s))
  assert.equal(s.tools.game, 129)

  // --args-file and enriched state/delta
  send(`call get_state --args-file "${argsFile}"`)
  const g = await waitForLine(2)
  assert.equal(g.ok, true, JSON.stringify(g))
  assert.ok(g.stateSnapshot, 'stateSnapshot missing')
  assert.equal(g.stateSnapshot.hp, 20)
  assert.ok(g.delta?.inventory, 'delta.inventory missing')

  // --no-wait task must remain queryable through the persistent session
  send('call path_to --args "{\\"x\\":1,\\"y\\":2,\\"z\\":3}" --no-wait')
  const p = await waitForLine(3)
  assert.ok(p.taskId, JSON.stringify(p))
  send(`task ${p.taskId}`)
  const t = await waitForLine(4)
  assert.equal(t.taskId, p.taskId, JSON.stringify(t))
  assert.ok(['done', 'running', 'queued'].includes(t.state), JSON.stringify(t))

  send('exit')
  const code = await new Promise((resolve) => child.on('exit', resolve))
  assert.equal(code, 0)
  console.log('persistent CLI OK: one session, args-file, state/delta, task survives commands')
} finally {
  try { child.kill() } catch { /* ignore */ }
  await new Promise((r) => fake.close(r))
  fs.rmSync(tmp, { recursive: true, force: true })
}
