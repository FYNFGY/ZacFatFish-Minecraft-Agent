#!/usr/bin/env node
/**
 * No forced fixed-view / pitch resets may fight ballistic aim.
 */
import fs from 'node:fs'

const SRC = 'D:/mc/ZFF MC Agent Development/development/src/src/mod/mod-mdk/src/main/java/dev/mcp/bridge'
const bridge = fs.readFileSync(`${SRC}/BridgeRuntime.java`, 'utf8')
const path = fs.readFileSync(`${SRC}/PathJob.java`, 'utf8')
const guard = fs.readFileSync(`${SRC}/ViewGuard.java`, 'utf8')

const hits = []
if (/ViewGuard\.tick\s*\(/.test(bridge)) hits.push('BridgeRuntime still calls ViewGuard.tick')
if (/setXRot\s*\(\s*0\.0[Ff]\s*\)/.test(path)) hits.push('PathJob still forces pitch to 0')
if (/setXRot\s*\(/.test(guard)) hits.push('ViewGuard still mutates pitch')
if (hits.length) {
  console.error('❌ forced view lock still present:\n' + hits.join('\n'))
  process.exit(1)
}
console.log('view lock removed: no ViewGuard.tick, no forced pitch reset')
