#!/usr/bin/env node
/** Bridge must expose all loaded mod versions for client-side zpck matching. */
import assert from 'node:assert/strict'
import fs from 'node:fs'

const src = fs.readFileSync('D:/mc/ZFF MC Agent Development/development/src/src/mod/mod-mdk/src/main/java/dev/mcp/bridge/Tools.java', 'utf8')
assert.match(src, /modVersions/)
assert.match(src, /loadedModVersions/)
assert.match(src, /ModList\.get\(\)\.getMods\(\)/)
const jar = [
  'D:/mc/ZFF MC Agent Development/development/src/src/mod/mod-mdk/build/libs/mcpbridge-0.2.0.jar',
  'D:/mc/ZFF MC Agent Development/development/release/Ph12/ZFF Bridge.jar',
].find((p) => fs.existsSync(p))
assert.ok(jar, 'bridge jar must be built or present in release/')
console.log('bridge modVersions contract OK')
