#!/usr/bin/env node
import { sanitizeChatText } from 'file:///D:/mc/ZFF MC Agent Development/development/src/src/plugin/zff-mc/src/tool-core/lib/chat-sanitize.mjs'

let pass = 0
let fail = 0
const check = (name, cond, detail) => {
  if (cond) { pass++; console.log('  ok   ', name) } else { fail++; console.log('  FAIL ', name, detail ?? '') }
}

check('newline/control stripped', sanitizeChatText('hello\nworld\u0000!') === 'hello world !', sanitizeChatText('hello\nworld\u0000!'))
check('section sign stripped', sanitizeChatText('a\u00A7cb') === 'a cb', sanitizeChatText('a\u00A7cb'))
check('unpaired surrogate stripped', sanitizeChatText('a\uD800b') === 'ab', sanitizeChatText('a\uD800b'))
check('trim/collapse', sanitizeChatText('  one   two  ') === 'one two')
check('length <= 256 code points', [...sanitizeChatText('x'.repeat(300))].length === 256)
check('command slash preserved', sanitizeChatText('/tp @s 0 64 0', { command: true }) === '/tp @s 0 64 0')

console.log(`\n${pass}/${pass + fail} checks passed`)
if (fail) process.exit(1)
