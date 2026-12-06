#!/usr/bin/env node
/** Plugin integration: zff_client starts the embedded standalone client and exposes its tools. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createZffPlugin } from '../src/plugin/zff-mc/index.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-plugin-integrated-'))
const ws = path.join(tmp, 'ws')
const home = path.join(tmp, 'dsh')
fs.mkdirSync(ws, { recursive: true })
fs.mkdirSync(path.join(home, 'zff-mc', 'prompts'), { recursive: true })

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
  const zffClient = registered.find((t) => t.name === 'zff_client')
  assert.ok(zffClient, 'zff_client registered')
  const served = await zffClient.execute({ action: 'serve' }, {})
  assert.equal(served.ok, true, JSON.stringify(served))
  assert.ok(served.home, 'serve returns home')
  const status = await zffClient.execute({ action: 'status' }, {})
  assert.equal(status.ok, true, JSON.stringify(status))
  assert.equal(status.tools?.game, 132)
  assert.ok(status.client?.home, 'client home reported')
  await zffClient.execute({ action: 'stop_client' }, {})
  console.log('plugin integrated client OK: serve/status/stop_client')
} finally {
  try { await registered.find((t) => t.name === 'zff_client')?.execute({ action: 'stop_client' }, {}) } catch { /* ignore */ }
  plugin.stop()
  fs.rmSync(tmp, { recursive: true, force: true })
}
