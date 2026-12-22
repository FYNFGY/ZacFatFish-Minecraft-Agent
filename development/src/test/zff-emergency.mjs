#!/usr/bin/env node
import { EmergencyState } from 'file:///D:/mc/ZFF MC Agent Development/development/src/src/plugin/zff-mc/src/tool-core/lib/emergency.mjs'

let pass = 0
let fail = 0
const check = (name, cond, detail) => {
  if (cond) { pass++; console.log('  ok   ', name) } else { fail++; console.log('  FAIL ', name, detail ?? '') }
}

const e = new EmergencyState()
e.updateEnv({
  food: 5,
  inventory: { used: 36, total: 36 },
  monsters: [{ type: 'zombie', x: 1, y: 0, z: -1 }],
  alerts: [{ kind: 'air_critical', interrupt: true, message: 'air 40/300' }],
})
e.ingest({ type: 'damage', data: { amount: 4, source: 'mob', health: 12 } })
e.ingest({ type: 'ore', data: { ores: [{ id: 'minecraft:copper_ore', x: 1, y: 0, z: 0 }] } })
e.ingest({ type: 'tool_low', data: { tool: 'minecraft:iron_pickaxe', remaining: 1, max: 250 } })
// first jobs snapshot is a baseline; a second one reports the terminal transition
e.updateJobs([{ id: 'j1', tool: 'mine_block', state: 'running', metrics: {} }])
e.updateJobs([{ id: 'j1', tool: 'mine_block', state: 'done', metrics: {} }])
const lines = e.buildAndClear()
check('health line', lines.some((l) => l.startsWith('HP -4')), lines)
check('monster line', lines.some((l) => l.startsWith('MONSTERS: zombie(1,0,-1)')), lines)
check('hard line', lines.some((l) => l.startsWith('HARD: air 40/300')), lines)
check('hungry line', lines.includes('HUNGRY: food<6'), lines)
check('full line', lines.includes('INVENTORY_FULL: inventory has no free slots'), lines)
check('ore line', lines.some((l) => l.startsWith('ORE: minecraft:copper_ore(1,0,0)')), lines)
check('tool-low line', lines.some((l) => l.startsWith('TOOL: minecraft:iron_pickaxe 耐久耗尽 (1/250)')), lines)
check('job line after emergencies', lines[lines.length - 1] === 'JOB: mine_block j1 done', lines)
check('cleared after pull', e.buildAndClear().length === 0)
e.updateEnv({ food: 5, inventory: { used: 1, total: 36 }, monsters: [] })
check('hungry does not repeat in the same episode', e.buildAndClear().length === 0)
e.updateEnv({ food: 20, inventory: { used: 1, total: 36 }, monsters: [] })
e.updateEnv({ food: 5, inventory: { used: 1, total: 36 }, monsters: [] })
check('hungry re-arms after leaving the state', e.buildAndClear().includes('HUNGRY: food<6'))
e.updateJobs([{ id: 'j2', tool: 'dig_shaft', state: 'running', metrics: { stuck: 0 } }])
e.updateJobs([{ id: 'j2', tool: 'dig_shaft', state: 'running', metrics: { stuck: 1, stuckMode: 'dig', stuckWindowMs: 3000 } }])
check('watchdog line', e.buildAndClear().some((l) => l.startsWith('WATCHDOG: dig_shaft j2')), e.buildAndClear())

console.log(`\n${pass}/${pass + fail} checks passed`)
if (fail) process.exit(1)
