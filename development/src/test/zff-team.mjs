#!/usr/bin/env node
/** 2026-11-02 rewrite: CR + SR only. */
import { TEAM_ROLES, buildTeam } from 'file:///D:/mc/ZFF MC Agent Development/development/src/src/plugin/zff-mc/src/team.mjs'

let pass = 0
let fail = 0
const check = (name, cond, detail) => {
  if (cond) { pass++; console.log('  ok   ', name) } else { fail++; console.log('  FAIL ', name, detail ?? '') }
}

check('only CR/SR roles', TEAM_ROLES.length === 2 && TEAM_ROLES.map((r) => r.role).join(',') === 'CR,SR', TEAM_ROLES.map((r) => r.role))
const r = buildTeam({ workspace: null, now: 1793535000000, cr: { status: 'idle' } })
check('two rows', r.rows.length === 2, r.rows.length)
check('CR row exists', r.rows.some((x) => x.role === 'CR'))
check('SR unreported', r.rows.find((x) => x.role === 'SR')?.state === 'unreported', r.rows.find((x) => x.role === 'SR'))
check('no AR/ESRA/ESRC rows', !r.rows.some((x) => ['AR', 'ESRA', 'ESRC'].includes(x.role)))

console.log(`\n${pass}/${pass + fail} checks passed`)
if (fail) process.exit(1)
