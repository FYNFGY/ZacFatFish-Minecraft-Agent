#!/usr/bin/env node
/**
 * Live-release smoke for the integrated plugin -> external stable client.
 * Requires a running client server and ZFF_CLIENT_HOME; not part of run-all.
 */
import assert from 'node:assert/strict'
import { createZffPlugin } from '../src/plugin/zff-mc/index.js'

assert.ok(process.env.ZFF_CLIENT_HOME, 'set ZFF_CLIENT_HOME to the running client home')

const registered = []
const tools = { register (t) { registered.push(t); return () => {} }, guard () { return () => {} }, restrict () { return () => {} } }
const webServer = { register () { return () => {} } }
const ctx = {
  get (k) {
    if (k === 'tools') return tools
    if (k === 'webServer') return webServer
    if (k === 'agents') return { get: () => null, list: () => [] }
    if (k === 'dshHomePath') return process.env.ZFF_TEST_DSH_HOME
    return undefined
  },
  on () { return () => {} },
  effect (fn) { try { fn() } catch { /* ignore */ } return () => {} },
  logger: { info: () => {}, warn: () => {}, error: () => {} },
}

const plugin = createZffPlugin({
  ctx,
  config: { modePresets: ['zff-mc'], clientOnly: true, workspaceDir: process.env.ZFF_TEST_WS || process.cwd(), requireRunSwitch: false, offlineEnv: true },
  logger: () => {},
})
plugin.start()
try {
  const z = registered.find((t) => t.name === 'zff_client')
  assert.ok(z, 'zff_client registered')
  const status = await z.execute({ action: 'status' }, {})
  assert.equal(status.ok, true, JSON.stringify(status))
  assert.equal(status.connected, true, 'live client must be connected')

  let state = await z.execute({ action: 'call', name: 'get_state', args: {} }, {})
  if (!state.player) state = await z.execute({ action: 'call', name: 'get_state', args: {} }, {})
  assert.ok(state.player, 'top-level player')
  assert.equal(state.player.alive, true)
  assert.ok(typeof state.player.health === 'number')
  assert.ok(Array.isArray(state.stateSnapshot.pos))
  assert.ok(state.alive === true)

  const q = await z.execute({ action: 'call', name: 'query_entities', args: { radius: 32, types: ['minecraft:pig'] } }, {})
  assert.ok(q.ok, JSON.stringify(q).slice(0, 500))
  const list = q.entities || q.result?.entities || []
  assert.ok(Array.isArray(list))

  const tracked = await z.execute({ action: 'call', name: 'track_entity', args: { type: 'minecraft:pig', ticks: 10, timeoutSeconds: 20 } }, {})
  assert.ok(tracked.jobId || tracked.result?.jobId, 'track returns jobId')
  const jobId = tracked.jobId || tracked.result?.jobId
  let end = null
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 300))
    const s = await z.execute({ action: 'call', name: 'job_status', args: { jobId } }, {})
    end = s.result || s
    if (['done', 'failed', 'cancelled'].includes(end.state || end.job?.state)) break
  }
  assert.ok(end, 'track job status')
  assert.ok(['done', 'failed'].includes(end.state || end.job?.state), JSON.stringify(end).slice(0, 500))
  console.log('plugin live client OK:', JSON.stringify({
    connected: status.connected,
    player: state.player.name,
    hp: state.player.health,
    entities: list.length,
    track: end.state || end.job?.state,
  }))
} finally {
  plugin.stop()
}
