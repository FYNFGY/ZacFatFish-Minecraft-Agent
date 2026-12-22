import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ToolUsage } from '../src/plugin/zff-mc/src/tool-core/lib/tool-usage.mjs'
import { ObservationCache } from '../src/plugin/zff-mc/src/loop/observation.mjs'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-usage-test-'))
const file = path.join(tmp, 'tool-usage.json')
fs.writeFileSync(file, JSON.stringify({
  version: 1, startedAt: Date.now() - 1000, total: 999,
  counts: { get_state: 500, scan_surface: 300, reachable_synthese: 199 },
}), 'utf8')

const usage = new ToolUsage({ file })
const snap = usage.snapshot()
assert.equal(snap.totalCalls, 0, 'legacy v1 must reset to a clean v2 history')
assert.ok(fs.readdirSync(tmp).some((n) => n.startsWith('tool-usage.json.legacy-v1-')), 'legacy file archived')
usage.record('mine_block')
assert.equal(usage.snapshot().totalCalls, 1)
assert.equal(usage.snapshot().counts[0].name, 'mine_block')

const calls = []
const runtime = {
  async invoke (name, args, extra) {
    calls.push({ name, internal: extra?.internal === true })
    return { ok: true, value: { player: { x: 1, y: 2, z: 3 }, inventory: { slots: [] } } }
  },
}
const observation = new ObservationCache({ runtime, workspace: tmp, intervalMs: 60000 })
await observation.refresh()
assert.ok(calls.length >= 6, 'observation should call its sensors')
assert.ok(calls.every((c) => c.internal), 'observation calls must be marked internal')

fs.rmSync(tmp, { recursive: true, force: true })
console.log('tool usage OK: internal observation calls excluded, v1 archived')
