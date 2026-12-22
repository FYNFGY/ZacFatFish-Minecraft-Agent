#!/usr/bin/env node
/** MF-17 result budget test. */
import assert from 'node:assert/strict'
import { budgetResult, DEFAULT_RESULT_BUDGET } from '../../zff-mc/src/tool-core/lib/result-budget.mjs'

const small = { ok: true, result: [1, 2, 3] }
assert.equal(budgetResult(small), small)
const big = { ok: true, rows: Array.from({ length: 5000 }, (_, i) => ({ i, text: 'x'.repeat(20) })) }
const out = budgetResult(big, DEFAULT_RESULT_BUDGET)
assert.equal(out.truncated, true)
assert.equal(out._budget.limit, DEFAULT_RESULT_BUDGET)
assert.ok(JSON.stringify(out).length < 30_000)
assert.ok(out.rows.length < big.rows.length)
assert.ok(out._budget.bytes <= DEFAULT_RESULT_BUDGET + 500)
console.log('budget: small unchanged; big truncated to', out._budget.bytes, 'bytes')
