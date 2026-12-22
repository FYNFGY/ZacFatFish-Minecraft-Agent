#!/usr/bin/env node
/** MF-19 JobManager test. */
import assert from 'node:assert/strict'
import { JobManager, normalizeJob } from '../../zff-mc/src/tool-core/lib/job-manager.mjs'

let calls = 0
const store = {
  async job (id) {
    calls++
    return calls < 2
      ? { jobId: id, state: 'running', progress: { done: 1 } }
      : { jobId: id, state: 'done', result: { ok: true } }
  },
  async cancel (id) { return { jobId: id, cancelled: true } },
  async jobs () { return { jobs: [{ jobId: 'a', state: 'running' }] } },
}
const jm = new JobManager(store, { pollMs: 1, timeoutMs: 1000 })
const s = await jm.status('j1')
assert.equal(s.state, 'running')
const w = await jm.wait('j1')
assert.equal(w.state, 'done')
assert.deepEqual(w.result, { ok: true })
const c = await jm.cancel('j1')
assert.equal(c.cancelled, true)
assert.equal((await jm.list()).jobs[0].state, 'running')
assert.equal(normalizeJob(null, 'x').state, 'unknown')
const t = await new JobManager({ async job (id) { return { jobId: id, state: 'running' } } }, { pollMs: 1, timeoutMs: 1 }).wait('j2')
assert.equal(t.state, 'timeout')
console.log('job-manager: status/wait/cancel/list/timeout ok')
