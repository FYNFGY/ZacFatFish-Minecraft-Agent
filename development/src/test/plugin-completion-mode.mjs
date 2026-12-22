#!/usr/bin/env node
/** Two prompt modes + the "通关游戏" auto-start trigger. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createZffPlugin } from '../src/plugin/zff-mc/index.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-completion-'))
const ws = path.join(tmp, 'any-directory')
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
  id: 'session-completion',
  status: 'idle',
  session: { header: { cwd: ws }, snapshotEvents: () => [] },
  ctx: { get: (k) => (k === 'agentPresets' ? { composedPreset: () => 'zff-mc-completion' } : undefined) },
  steer () {},
}
const serverAgent = {
  id: 'session-server-trigger',
  status: 'idle',
  session: { header: { cwd: ws }, snapshotEvents: () => [] },
  ctx: { get: (k) => (k === 'agentPresets' ? { composedPreset: () => 'zff-mc' } : undefined) },
  steer () {},
}

const p = createZffPlugin({
  ctx,
  config: { modePresets: ['zff-mc', 'zff-mc-completion'], workspaceDir: ws, offlineEnv: true, requireRunSwitch: false },
  spawnImpl: () => { throw new Error('must not spawn in prompt test') },
})
p.start()
try {
  const completion = p.buildPromptBundle(agent)
  assert.ok(completion.sections.includes('rules'))
  assert.match(completion.text, /Ender Dragon|末地|烈焰|stronghold|recipe_lookup/)
  assert.match(completion.text, /下矿|耐久|备用镐/)
  assert.match(completion.text, /食物/)
  assert.match(completion.text, /通关游戏/)
  assert.doesNotMatch(completion.text, /zff__\*/)

  const decision = {
    kind: 'enter',
    messages: [{
      id: 'm-completion-1', role: 'user', source: { kind: 'user' }, content: '通关游戏',
    }],
  }
  const out = p.enterWithPrompts(agent, decision)
  assert.ok(out.messages.length >= 1)
  assert.match(JSON.stringify(out.messages), /End|通关|烈焰|末地/)
  const st = p.stateOf(agent)
  assert.equal(st.promptMode, 'completion')
  assert.equal(st.run.state, 'running')
  const runFile = path.join(ws, 'runtime', 'zff-run.json')
  assert.equal(JSON.parse(fs.readFileSync(runFile, 'utf8')).state, 'running')

  const again = p.enterWithPrompts(agent, decision)
  assert.ok(again.messages.length >= 1)

  // A server-companion session must switch to completion just by typing the phrase.
  const serverBefore = p.buildPromptBundle(serverAgent)
  assert.ok(serverBefore.sections.includes('persona'))
  assert.doesNotMatch(serverBefore.text, /末地：水晶与龙|Ender Dragon/)
  const serverOut = p.enterWithPrompts(serverAgent, {
    kind: 'enter',
    messages: [{ id: 'm-completion-2', role: 'user', source: { kind: 'user' }, content: '通关游戏' }],
  })
  assert.match(JSON.stringify(serverOut.messages), /末地|Ender Dragon|烈焰/)
  const serverState = p.stateOf(serverAgent)
  assert.equal(serverState.promptMode, 'completion')
  assert.equal(serverState.run.state, 'running')

  console.log('plugin completion mode OK: two prompts + 通关游戏 auto-start in', ws)
} finally {
  p.stop()
  fs.rmSync(tmp, { recursive: true, force: true })
}
