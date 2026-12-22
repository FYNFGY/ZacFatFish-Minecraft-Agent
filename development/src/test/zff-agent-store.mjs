#!/usr/bin/env node
/** MF-18 AgentStore facade test. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AgentStore } from '../../zff-mc/src/tool-core/agent-store.mjs'

const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-agentstore-'))
const s = new AgentStore(ws)
await s.ensure()
await s.memoryWrite('goal.md', '# goal\nmine iron\n')
const read = await s.memoryRead('goal.md')
assert.match(read.content, /mine iron/)
await s.crSet('city.main', { x: 1, z: 2 })
assert.deepEqual((await s.crGet('city.main')).value, { x: 1, z: 2 })
assert.equal((await s.crList('city.')).count, 1)
assert.equal((await s.todoList()).ok, false)
fs.rmSync(ws, { recursive: true, force: true })
console.log('agent-store: memory/cr/namespace/todo facade ok')
