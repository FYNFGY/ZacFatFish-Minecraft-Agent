#!/usr/bin/env node
/** Release packaging: client zip, slim plugin zip, Bridge modVersions, manifest. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { readZipEntries } from '../src/client/core/zip-reader.mjs'

const REL = 'D:/mc/ZFF MC Agent Development/development/release/Ph12'
const manifest = JSON.parse(fs.readFileSync(path.join(REL, 'release.manifest.json'), 'utf8'))
assert.equal(manifest.toolCount, 129)
assert.equal(manifest.rootTools, 11)
assert.ok(manifest.client?.file)
assert.ok(manifest.plugin?.file)

const clientZip = readZipEntries(path.join(REL, 'zff-client.zip'), { maxEntry: 128 * 1024 * 1024, maxTotal: 512 * 1024 * 1024 })
for (const name of [
  'bin/zff-client.exe',
  'bin/zff-debug.exe',
  'bin/node.exe',
  'zpck/create+6.0.0.zpck',
  'zpck/jei+19.0.0.zpck',
  'zpck/xaero+24.0.0.zpck',
  'vendor/zff-mc/src/tool-core/runtime.mjs',
  'skills/zff-client/SKILL.md',
  'skills/zff-client/references/TOOL-PROTOCOL.md',
  'skills/zff-client/references/TOOL-CATALOG.md',
  'skills/zff-client/references/CLI-REPL.md',
  'skills/zff-client/references/AI-PLAYER-MANUAL.md',
]) assert.ok(clientZip.has(name), name)
assert.equal(manifest.skills?.entry, 'skills/zff-client/SKILL.md')
assert.ok(fs.existsSync(path.join(REL, 'skills/zff-client/SKILL.md')))
assert.ok(fs.existsSync(path.join(REL, 'skills/zff-client/references/TOOL-PROTOCOL.md')))

const pluginZip = readZipEntries(path.join(REL, 'zff-mc-plugin.zip'))
for (const name of [
  'index.js',
  'src/plugin/main.mjs',
  'src/client/sdk.mjs',
  'src/client/cli.mjs',
  'src/client/vendor/zff-mc/src/tool-core/runtime.mjs',
  'skills/zff-client/SKILL.md',
  'AI PLAYER MANUEL.md',
  'defaults/tools.md',
  'defaults/rules.md',
  'defaults/completion/tools.md',
  'defaults/completion/rules.md',
  'defaults/completion/persona.md',
  'presets/zff-mc-completion.patch.yml',
]) {
  assert.ok(pluginZip.has(name), name)
}
assert.ok(pluginZip.get('defaults/tools.md').data.includes(Buffer.from('zff_client')))
assert.ok(pluginZip.get('AI PLAYER MANUEL.md').data.includes(Buffer.from('zff_client')))

const bridge = readZipEntries(path.join(REL, 'ZFF Bridge.jar'))
const tools = bridge.get('dev/mcp/bridge/Tools.class')
assert.ok(tools, 'Tools.class')
assert.ok(tools.data.includes(Buffer.from('modVersions')), 'modVersions missing from Bridge class')
console.log('release artifacts OK: client/plugin/bridge/manifest')
