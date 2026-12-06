#!/usr/bin/env node
/** MCP version: two prompt modes + 通关游戏 auto-start. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createZffPlugin } from '../zff-mc-plugin/index.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-mcp-completion-'))
const ws = path.join(tmp, 'any-dir')
const home = path.join(tmp, 'dsh')
fs.mkdirSync(ws, { recursive: true })
fs.mkdirSync(path.join(home, 'zff-mc'), { recursive: true })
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
const agent = {
  id: 'mcp-completion', status: 'idle',
  session: { header: { cwd: ws }, snapshotEvents: () => [] },
  ctx: { get: (k) => (k === 'agentPresets' ? { composedPreset: () => 'zff-mc-completion' } : undefined) },
  steer () {},
}
const p = createZffPlugin({
  ctx,
  config: { modePresets: ['zff-mc', 'zff-mc-completion'], mcpServer: { enabled: false }, requireRunSwitch: false },
  pkgRoot: 'D:/mc/zff-mcp/zff-mc-plugin/defaults',
  fetchImpl: async () => { throw new Error('offline') },
  spawnImpl: () => { throw new Error('no spawn') },
  logger: () => {},
})
p.start()
try {
  const completion = p.buildPromptBundle(agent)
  assert.match(completion.text, /Ender Dragon|末地|烈焰|mcp__mc__/)
  assert.match(completion.text, /下矿|耐久|备用镐/)
  assert.doesNotMatch(completion.text, /zff_client \{action/)
  const out = p.enterWithPrompts(agent, {
    kind: 'enter',
    messages: [{ id: 'm1', role: 'user', source: { kind: 'user' }, content: '通关游戏' }],
  })
  assert.match(JSON.stringify(out.messages), /mcp__mc__|Ender Dragon|末地|烈焰/)
  assert.equal(p.stateOf(agent).promptMode, 'completion')
  assert.equal(p.stateOf(agent).run.state, 'running')
  console.log('MCP completion mode OK: two prompts + 通关游戏 auto-start')
} finally {
  p.stop()
  fs.rmSync(tmp, { recursive: true, force: true })
}
