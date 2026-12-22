#!/usr/bin/env node
/**
 * Skill catalog contract for the standalone ZFF client.
 * There is exactly one skill; obsolete per-tool skills must not come back.
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = 'D:/mc/ZFF MC Agent Development/development/src'
const SKILLS = path.join(ROOT, 'skills')
const failures = []
const check = (name, ok, detail = '') => { if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ''}`) }

const dirs = fs.readdirSync(SKILLS, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()
check('exactly one skill directory', dirs.length === 1, dirs.join(', '))
check('skill is zff-client', dirs[0] === 'zff-client', dirs[0])

const file = path.join(SKILLS, 'zff-client', 'SKILL.md')
check('zff-client has SKILL.md', fs.existsSync(file), file)
const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/)
check('zff-client frontmatter', Boolean(m))
if (m) {
  const name = (m[1].match(/^name:\s*(.+)$/m) || [])[1]?.trim()
  const desc = (m[1].match(/^description:\s*(.+)$/m) || [])[1]?.trim()
  const body = m[2]
  check('name matches', name === 'zff-client', name)
  check('description length', Boolean(desc && desc.length >= 20 && desc.length <= 400), String(desc?.length))
  check('body <= 8192 bytes', Buffer.byteLength(body, 'utf8') <= 8192, String(Buffer.byteLength(body, 'utf8')))
  for (const term of ['zff-client', 'status', 'instances', 'connect', 'tools', 'call', '--args', 'task', 'launch', 'stop', 'zpck', 'tool_unavailable_mod']) {
    check(`body documents ${term}`, body.includes(term))
  }
  for (const ref of ['TOOL-PROTOCOL.md', 'TOOL-CATALOG.md', 'CLI-REPL.md', 'AI-PLAYER-MANUAL.md']) {
    check(`reference exists ${ref}`, fs.existsSync(path.join(SKILLS, 'zff-client', 'references', ref)), ref)
    check(`body links ${ref}`, body.includes(`references/${ref}`), ref)
  }
  check('body declares CLI-only', /CLI Only|只能通过/.test(body))
  check('body forbids SDK/HTTP bypass', body.includes('禁止') && body.includes('SDK') && body.includes('HTTP'))
  for (const old of ['zff-mc-gameplay', 'zff-mc-combat', 'zff-mc-jobs', 'zff-mc-create', 'zff-mc-dev', 'zff-mc-troubleshoot']) {
    check(`body does not reference ${old}`, !body.includes(old))
  }
}
const readme = fs.readFileSync(path.join(SKILLS, 'README.md'), 'utf8')
check('README references zff-client', readme.includes('zff-client'))
check('README records deletion', /删除/.test(readme))

if (failures.length) {
  console.error('skills layout failures:')
  for (const f of failures) console.error(' - ' + f)
  process.exit(1)
}
console.log('skills OK: 1 standalone client skill; tool skills removed')
