#!/usr/bin/env node
/** .zpck format, version gating and installed tool visibility. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { ToolPackageManager } from '../src/client/core/packages.mjs'
import { readZipEntries } from '../src/client/core/zip-reader.mjs'
import { satisfies, requirementsMatch } from '../src/client/core/versions.mjs'
import { zipDirSync } from '../scripts/zip.mjs'

const BUILTIN = 'D:/mc/ZFF MC Agent Development/development/src/src/client/zpck'
for (const f of ['create+6.0.0.zpck', 'jei+19.0.0.zpck', 'xaero+24.0.0.zpck']) {
  assert.equal(fs.existsSync(path.join(BUILTIN, f)), true, f)
  const entries = readZipEntries(path.join(BUILTIN, f))
  assert.ok(entries.has('manifest.json'))
  const m = JSON.parse(entries.get('manifest.json').data.toString('utf8'))
  assert.equal(m.format, 'zpck/1')
  assert.ok(m.tools.length > 0)
}
assert.equal(satisfies('6.0.3', '>=6.0.0 <7.0.0'), true)
assert.equal(satisfies('7.0.0', '>=6.0.0 <7.0.0'), false)
assert.equal(satisfies('19.2.1', '>=19.0.0 <20.0.0'), true)
assert.equal(requirementsMatch({ modId: 'create', version: '>=6 <7' }, { create: '6.0.1' }), true)

const manager = new ToolPackageManager({ dirs: [BUILTIN], mods: { create: '6.0.1', jei: '19.1.0' } })
const listed = manager.list()
assert.equal(listed.ok, true)
assert.equal(listed.errors.length, 0, JSON.stringify(listed.errors))
assert.equal(listed.packages.find((p) => p.id === 'create').active, true)
assert.equal(listed.packages.find((p) => p.id === 'jei').active, true)
assert.equal(listed.packages.find((p) => p.id === 'xaero').active, false)
assert.ok(manager.activeTools().has('create_action'))
assert.ok(!manager.activeTools().has('query_xaero_map'))
manager.setMods({ create: '5.0.0', jei: '19.1.0' })
assert.equal(manager.list().packages.find((p) => p.id === 'create').active, false)
assert.ok(!manager.activeTools().has('create_action'))

// Install a third-party declarative bridge tool.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zpck-test-'))
const stage = path.join(tmp, 'stage')
fs.mkdirSync(stage, { recursive: true })
const demo = {
  format: 'zpck/1', id: 'demo', version: '1.2.0',
  requires: { modId: 'demo', version: '>=1.0.0 <2.0.0' },
  tools: [{ name: 'demo_status', bridgeTool: 'demo_status', description: 'demo status', parameters: { type: 'object', properties: {} } }],
}
fs.writeFileSync(path.join(stage, 'manifest.json'), JSON.stringify(demo))
const demoPack = path.join(tmp, 'demo+1.2.0.zpck')
zipDirSync(stage, demoPack)
const user = path.join(tmp, 'user')
const m2 = new ToolPackageManager({ dirs: [BUILTIN, user], mods: { demo: '1.5.0' } })
const inst = m2.install(demoPack)
assert.equal(inst.ok, true)
assert.ok(m2.list().packages.find((p) => p.id === 'demo').active)
assert.equal(m2.activeTools().get('demo_status').bridgeTool, 'demo_status')
assert.throws(() => m2.install(demoPack), /already_installed/)
assert.equal(manager.remove('create').ok, false)
assert.equal(fs.existsSync('D:/mc/ZFF MC Agent Development/development/src/src/client/zpck/create+6.0.0.zpck'), true)

// Path traversal package must be rejected.
const badDir = path.join(tmp, 'bad')
fs.mkdirSync(badDir, { recursive: true })
fs.writeFileSync(path.join(badDir, 'manifest.json'), JSON.stringify({ format: 'zpck/1', id: 'bad', version: '1.0.0', tools: [] }))
const badPack = path.join(tmp, 'bad.zpck')
zipDirSync(badDir, badPack)
// zipDirSync cannot create a traversal member; simulate by manifest traversal check via id
const badManifestDir = path.join(tmp, 'bad2')
fs.mkdirSync(badManifestDir, { recursive: true })
fs.writeFileSync(path.join(badManifestDir, 'manifest.json'), JSON.stringify({ format: 'zpck/1', id: '../evil', version: '1.0.0', tools: [] }))
const bad2 = path.join(tmp, 'bad2.zpck')
zipDirSync(badManifestDir, bad2)
const scanBad = new ToolPackageManager({ dirs: [tmp], mods: {} }).scan()
assert.ok(scanBad.errors.some((e) => /zpck_bad_id|bad_id/.test(e.error)), JSON.stringify(scanBad.errors))

fs.rmSync(tmp, { recursive: true, force: true })
console.log('zpck OK: format/version/activation/install/conflict/traversal')
