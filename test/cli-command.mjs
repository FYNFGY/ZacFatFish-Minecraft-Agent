#!/usr/bin/env node
/** Python-style CLI command parser: tools names + positional + --force. */
import assert from 'node:assert/strict'
import { canonicalTool, parseToolInvocation } from '../src/client/cli-command.mjs'

assert.equal(canonicalTool('collect_drop'), 'collect_drops')
assert.equal(canonicalTool('cllect_drop'), 'collect_drops')

let r = parseToolInvocation(['collect_drop', 'radius=8'])
assert.equal(r.tool, 'collect_drops')
assert.deepEqual(r.args, { radius: 8 })

r = parseToolInvocation(['collect_item', 'minecraft:oak_log', 'radius=8'])
assert.equal(r.args.item_id, 'minecraft:oak_log')
assert.equal(r.args.radius, 8)

r = parseToolInvocation(['mine_block', '12', '64', '-3'])
assert.deepEqual(r.args, { x: 12, y: 64, z: -3 })

r = parseToolInvocation(['path_to', '12', '64', '-3', '--force', '--timeout', '30'])
assert.deepEqual(r.args, { force: true, timeoutSeconds: 30, x: 12, y: 64, z: -3 })

r = parseToolInvocation(['chat_turn', 'message=hello'])
assert.equal(r.args.message, 'hello')

assert.throws(() => parseToolInvocation(['craft', 'oak_planks', '--args', '[]']), /JSON object/)
console.log('CLI command parser OK: tools names / positional / --force / aliases')
