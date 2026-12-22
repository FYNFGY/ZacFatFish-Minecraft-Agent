#!/usr/bin/env node
/** Manifest/alias/version contract (MF-09/MF-11/MF-12/MF-15). */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createToolRuntime } from '../../zff-mc/src/tool-core/runtime.mjs'
import { bridgeCompatible, versionCheck } from '../../zff-mc/src/tool-core/version.mjs'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const CLI = 'D:\\mc\\ZFF MC Agent Development\\development\\src\\src\\plugin\\zff-mc\\src\\cli.mjs'
let pass = 0
let fail = 0
const ok = (name, cond, detail) => {
  if (cond) pass++
  else { fail++; console.log(`FAIL ${name} ${detail === undefined ? '' : JSON.stringify(detail)}`) }
}

const rt = createToolRuntime({ workspace: ROOT })
const m = rt.manifest()
ok('manifest 135 tools', m.toolCount === 135 && m.tools.length === 135, m.toolCount)
ok('manifest aliases resolve', rt.resolveToolName('entity_query') === 'query_entities' && rt.resolveToolName('query') === 'query_entities')
ok('manifest status implemented', m.tools.every((t) => t.status === 'implemented'))
ok('manifest deprecated marked', m.tools.find((t) => t.name === 'entity_query')?.deprecated?.aliasOf === 'query_entities')

ok('bridge 0.2.0 compatible', bridgeCompatible('0.2.0').ok === true)
ok('bridge 0.2.0-test compatible', bridgeCompatible('0.2.0-test').ok === true)
ok('bridge 0.3.0 rejected', bridgeCompatible('0.3.0').ok === false && bridgeCompatible('0.3.0').error === 'version_mismatch')
ok('bridge missing rejected', bridgeCompatible('').ok === false)
ok('versionCheck shape', versionCheck({ bridgeVersion: '0.2.0' }).ok === true)

const r = spawnSync(process.execPath, [CLI, 'tool', 'list', '--manifest', '--json'], { cwd: ROOT, encoding: 'utf8' })
let j = null
try { j = JSON.parse(r.stdout.trim().split(/\r?\n/).pop()) } catch { /* ignore */ }
ok('CLI tool list --manifest', r.status === 0 && j?.manifest?.toolCount === 135, { status: r.status, stderr: r.stderr?.slice(0, 300) })

fs.mkdirSync(path.join(ROOT, 'evidence/docs'), { recursive: true })
fs.writeFileSync(path.join(ROOT, 'evidence/docs/manifest-version.json'), JSON.stringify({ ok: fail === 0, pass, fail }, null, 2) + '\n', 'utf8')
console.log(`${pass}/${pass + fail} checks passed`)
process.exit(fail ? 1 : 0)
