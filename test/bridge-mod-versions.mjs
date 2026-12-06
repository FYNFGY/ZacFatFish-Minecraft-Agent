#!/usr/bin/env node
/** Bridge must expose all loaded mod versions for client-side zpck matching. */
import assert from 'node:assert/strict'
import fs from 'node:fs'

const src = fs.readFileSync('D:/mc/MCP Development/src/mod/mod-mdk/src/main/java/dev/mcp/bridge/Tools.java', 'utf8')
assert.match(src, /modVersions/)
assert.match(src, /loadedModVersions/)
assert.match(src, /ModList\.get\(\)\.getMods\(\)/)
const jar = 'D:/mc/MCP Development/src/mod/mod-mdk/build/libs/mcpbridge-0.2.0.jar'
assert.equal(fs.existsSync(jar), true, 'bridge jar must be built')
console.log('bridge modVersions contract OK')
