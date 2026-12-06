#!/usr/bin/env node
/** MF-20 security policy unit tests. */
import assert from 'node:assert/strict'
import path from 'node:path'
import { canRunCommand, canFetchUrl, safeFilename, canWritePath, redactToken, canAdminShutdown } from '../../zff-mc/src/tool-core/lib/policy.mjs'

let pass = 0
const ok = (name, fn) => { fn(); pass++; console.log(`ok ${name}`) }

ok('dangerous command denied', () => assert.equal(canRunCommand('give @s diamond').ok, false))
ok('tp denied', () => assert.equal(canRunCommand('/tp @s 0 64 0').ok, false))
ok('list allowed', () => assert.equal(canRunCommand('list').ok, true))
ok('allowlist explicit', () => assert.equal(canRunCommand('tp @s 0 64 0', { allowlist: ['tp'] }).ok, true))
ok('private URL denied', () => assert.equal(canFetchUrl('http://127.0.0.1:8080/a.nbt').ok, false))
ok('file URL denied', () => assert.equal(canFetchUrl('file:///C:/a.nbt').ok, false))
ok('https URL allowed', () => assert.equal(canFetchUrl('https://example.com/a.nbt').ok, true))
ok('safe filename', () => assert.equal(safeFilename('../../evil.nbt'), '_.._evil.nbt'))
ok('path jail', () => {
  const root = path.resolve('C:/workspace')
  assert.equal(canWritePath(path.join(root, 'a.txt'), [root]).ok, true)
  assert.equal(canWritePath(path.join(root, '..', 'evil.txt'), [root]).ok, false)
})
ok('token redacted', () => assert.equal(redactToken('Authorization: Bearer abcdefghijklmnop').includes('abcdefghijklmnop'), false))
ok('admin exact match', () => assert.equal(canAdminShutdown('Alice', ['alice']), true))
ok('admin non-match', () => assert.equal(canAdminShutdown('Bob', ['alice']), false))

console.log(`${pass}/${pass} checks passed`)
