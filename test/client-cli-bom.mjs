#!/usr/bin/env node
/** CLI --args-file must strip a real UTF-8 BOM (regression: /^\\uFEFF/ matched a backslash). */
import assert from 'node:assert/strict'
import fs from 'node:fs'

const src = fs.readFileSync(new URL('../src/client/cli.mjs', import.meta.url), 'utf8')
assert.match(src, /replace\(\/\^\\uFEFF\/, ''\)/)
assert.doesNotMatch(src, /replace\(\/\^\\\\uFEFF\//)
console.log('client args-file BOM regex OK')
