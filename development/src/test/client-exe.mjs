#!/usr/bin/env node
/** Verify the bin directory contains runnable main/debug executables. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BIN = 'D:/mc/ZFF MC Agent Development/development/src/src/client/bin'
for (const f of ['zff-client.exe', 'zff-debug.exe', 'zff-client.mjs', 'zff-debug.mjs', 'node.exe']) {
  assert.equal(fs.existsSync(path.join(BIN, f)), true, `missing ${f}`)
}
const client = execFileSync(path.join(BIN, 'zff-client.exe'), ['help'], { encoding: 'utf8', timeout: 15_000 })
assert.match(client, /zff-client <command>/)
const debug = execFileSync(path.join(BIN, 'zff-debug.exe'), ['--help'], { encoding: 'utf8', timeout: 15_000 })
assert.match(debug, /zff-debug \[--port/)
console.log('client exe OK: main/debug in same bin')
