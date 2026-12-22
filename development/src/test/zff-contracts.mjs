#!/usr/bin/env node
/** MF-10 contract vocabulary test. */
import assert from 'node:assert/strict'
import { ERROR_CODES, JOB_STATES, normalizeError, listEnvelope, isTerminalJob, assertEnvelope } from '../../zff-mc/src/tool-core/lib/contracts.mjs'

assert.ok(ERROR_CODES.includes('inventory_full'))
assert.ok(ERROR_CODES.includes('version_mismatch'))
assert.deepEqual(normalizeError({ code: 'blocked', message: 'x' }), { ok: false, error: 'blocked', message: 'x' })
assert.equal(normalizeError({ code: 'weird' }).error, 'internal')
assert.deepEqual(listEnvelope([1, 2]), { items: [1, 2], total: 2, truncated: false })
assert.equal(isTerminalJob('done'), true)
assert.equal(isTerminalJob('running'), false)
assert.equal(assertEnvelope({ ok: true }), true)
assert.throws(() => assertEnvelope({ ok: false, error: 'weird' }))
assert.equal(JOB_STATES.includes('cancelled'), true)
console.log('contracts: error/job/list/envelope ok')
