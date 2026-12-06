#!/usr/bin/env node
/** Default prompt/UI text must match the integrated zff_client surface. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')

const tools = read('src/plugin/zff-mc/defaults/tools.md')
assert.match(tools, /zff_client/)
assert.match(tools, /action:"connect"/)
assert.match(tools, /get_state.*感知|感知响应/)
assert.match(tools, /task_status/)
assert.doesNotMatch(tools, /所有工具响应顶层/)

const rules = read('src/plugin/zff-mc/defaults/rules.md')
assert.match(tools, /下矿|耐久|备用镐/)
assert.match(tools, /食物/)
assert.match(rules, /下矿|耐久|备用镐/)
assert.match(rules, /食物/)
assert.doesNotMatch(rules, /已运行的独立 client/)

const preset = read('src/plugin/zff-mc/presets/zff-mc.patch.yml')
const suffix = preset.split('\n').find((line) => line.includes('suffix:')) || ''
assert.match(suffix, /zff_client/)
assert.doesNotMatch(suffix, /zff__\*/)

const clientJs = read('src/plugin/zff-mc/client.js')
assert.doesNotMatch(clientJs, /`zff__\*` 先/)
assert.match(clientJs, /`zff_client`/)

const track = read('src/plugin/zff-mc/src/tool-core/tools/minecraft/perception/environment/track_entity.mjs')
assert.match(track, /默认 16 格|radius/)

console.log('plugin prompt integration OK: zff_client / connect / no stale zff__* persona')
