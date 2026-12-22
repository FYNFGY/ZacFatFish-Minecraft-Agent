#!/usr/bin/env node
import { synthesize } from 'file:///D:/mc/ZFF MC Agent Development/development/src/src/plugin/zff-mc/src/tool-core/lib/reachability.mjs'

let pass = 0
let fail = 0
const check = (name, cond, detail) => {
  if (cond) { pass++; console.log('  ok   ', name) } else { fail++; console.log('  FAIL ', name, detail ?? '') }
}
const air = { id: 'minecraft:air', air: true, full: false, nonFull: false, loaded: true }
const stone = { id: 'minecraft:stone', air: false, full: true, nonFull: false, loaded: true }
const torch = { id: 'minecraft:torch', air: false, full: false, nonFull: true, loaded: true }
const grid = (at) => synthesize({ px: 0, pz: 0, feetY: 1, blockAt: at }).grid
const row = (g, n) => g[n].split('')

// flat stone floor at y=0, player feet y=1
const flat = grid((x, y) => y === 0 ? stone : y > 0 ? air : stone)
check('flat center', flat[7][7] === '%', flat[7])
check('flat o', row(flat, 7).filter((c) => c === 'o').length >= 12 && flat[7].length === 15, flat[7])

const up = grid((x, y, z) => y === 0 ? stone : (x === 1 && z === 0 && y === 1) ? stone : y > 0 ? air : stone)
check('step up +', up[7].includes('+'), up[7])

const head = grid((x, y, z) => y === 0 ? stone : (x === 0 && z === -1 && y === 2) ? stone : y > 0 ? air : stone)
check('head u', head[6][7] === 'u', head[6])

const torchCase = grid((x, y, z) => y === 0 ? stone : (x === 0 && z === -1 && y === 2) ? torch : y > 0 ? air : stone)
check('non-full &', torchCase[6][7] === '&', torchCase[6])

const pit = grid((x, y, z) => y < 1 ? air : y === 1 ? air : air)
check('deep pit d', pit[7].includes('d'), pit[7])

// User example 1: 3x3 dead-end tunnel, north head-blocked, south one-block step.
const tunnel = grid((x, y, z) => {
  if (y === 0) return stone
  if (Math.abs(x) > 1 || z < -2 || z > 2) return stone
  if (x === 0 && z === -1 && y === 2) return stone
  if (x === 0 && z === 1 && y === 1) return stone
  if (x === 0 && z >= -1 && z <= 1 && y <= 3) return air
  return stone
})
check('example1 north u', tunnel[6][7] === 'u', tunnel[6])
check('example1 south +', tunnel[8][7] === '+', tunnel[8])
check('example1 west *', tunnel[7][6] === '*', tunnel[7])
check('example1 east *', tunnel[7][9] === '*', tunnel[7])

// User example 4: high step west of the player (corridor along -x).
const high = grid((x, y, z) => {
  if (z !== 0) return stone
  if (x >= 1 || x <= -5) return stone
  if (y === 0) return stone
  if (x === -3 && y === 1) return stone
  if (y <= 3) return air
  return stone
})
check('example4 west o', high[7][6] === 'o', high[7])
check('example4 west =', high[7][5] === '=', high[7])
check('example4 west +', high[7][4] === '+', high[7])

console.log(`\n${pass}/${pass + fail} checks passed`)
if (fail) process.exit(1)
