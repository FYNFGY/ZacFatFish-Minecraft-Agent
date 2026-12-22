import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createZffPlugin } from '../src/plugin/zff-mc/index.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-start-gate-'))
const dsh = path.join(tmp, 'dsh')
fs.mkdirSync(path.join(dsh, 'zff-mc'), { recursive: true })
const ws = path.join(tmp, 'workspace')
fs.mkdirSync(path.join(ws, 'runtime'), { recursive: true })
const registered = []
const tools = { register (t) { registered.push(t); return () => {} }, guard () { return () => {} }, restrict () { return () => {} } }
const web = { register () { return () => {} } }
const agent = {
  id: 'start-gate', status: 'idle',
  session: { header: { cwd: ws }, snapshotEvents: () => [] },
  steer () {},
}
const ctx = {
  get (k) {
    if (k === 'dshHomePath') return dsh
    if (k === 'tools') return tools
    if (k === 'webServer') return web
    if (k === 'agents') return { get: () => null, list: () => [] }
  },
  on () { return () => {} },
  effect (fn) { try { fn() } catch {} return () => {} },
  logger: { info: () => {}, warn: () => {}, error: () => {} },
}
const plugin = createZffPlugin({
  ctx,
  config: {
    modePresets: ['zff-mc'], workspaceDir: ws, offlineEnv: true,
    requireRunSwitch: true, tickMs: 600000,
  },
  pkgRoot: 'D:/mc/ZFF MC Agent Development/development/src/src/plugin/zff-mc/defaults',
  logger: () => {},
})
plugin.start()
try {
  const cli = registered.find((t) => t.name === 'cli')
  assert.ok(cli, 'cli tool must exist')
  const blocked = await cli.execute({ command: 'mine_block x=1 y=2 z=3' }, { agent })
  assert.equal(blocked.ok, false, JSON.stringify(blocked))
  assert.equal(blocked.error, 'not_started', JSON.stringify(blocked))
  const control = await cli.execute({ command: 'stop_client' }, { agent })
  assert.equal(control.ok, true, JSON.stringify(control))
  console.log('plugin start gate OK: game command rejected before ▶')
} finally {
  plugin.stop()
  fs.rmSync(tmp, { recursive: true, force: true })
}
