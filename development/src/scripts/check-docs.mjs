#!/usr/bin/env node
/**
 * Current docs contract for the rewritten client.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const REPO = path.resolve(ROOT, '..', '..')
const DOCS = path.resolve(ROOT, '..', 'docs')
const EVIDENCE = path.join(REPO, 'test', 'test_log', 'Ph12')
const failures = []
const checks = []
const check = (name, ok, detail = '') => { checks.push({ name, ok: !!ok, detail }); if (!ok) failures.push({ name, detail }) }
const resolveDocPath = (p) => p.startsWith('docs/') ? path.join(DOCS, p.slice('docs/'.length)) : path.join(ROOT, p)

for (const p of [
  'docs/README.md',
  'docs/00-overview/CLIENT-ARCHITECTURE.md',
  'docs/00-overview/STANDALONE-CLIENT.md',
  'docs/00-overview/LAUNCHER.md',
  'docs/00-overview/DEBUGGER.md',
  'docs/00-overview/MOD-PACKAGES.md',
  'docs/00-overview/MEMORY.md',
  'docs/00-overview/Mission.md',
  'docs/Ph10/README.md',
  'docs/Ph11/README.md',
  'docs/Ph12/README.md',
  'docs/Ph12/2026-12-22.md',
  'skills/zff-client/SKILL.md',
  'skills/zff-client/references/TOOL-PROTOCOL.md',
  'skills/zff-client/references/TOOL-CATALOG.md',
  'skills/zff-client/references/CLI-REPL.md',
  'skills/zff-client/references/AI-PLAYER-MANUAL.md',
]) check(`required ${p}`, fs.existsSync(resolveDocPath(p)), p)

for (const old of [
  'docs/00-overview/TOOL-PROTOCOL.md',
  'docs/00-overview/CLI-REPL.md',
  'docs/00-overview/AI PLAYER MANUEL.md',
  'docs/10-tools/TOOL-CATALOG.md',
]) check(`tool docs moved out of ${old}`, !fs.existsSync(resolveDocPath(old)), old)

const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/plugin/zff-mc/src/tool-core/tools/catalog.json'), 'utf8'))
check('catalog 129 primitives', catalog.count === 129, String(catalog.count))
const catalogDoc = fs.readFileSync(path.join(ROOT, 'skills/zff-client/references/TOOL-CATALOG.md'), 'utf8')
check('catalog doc lists 129', catalogDoc.includes('129'), 'skills/zff-client/references/TOOL-CATALOG.md')
check('catalog doc lists root wait_event', catalogDoc.includes('wait_event'))
check('catalog doc lists action/perception/base', ['action', 'perception', 'base'].every((x) => catalogDoc.includes(x)))

const active = ['docs/README.md', 'docs/00-overview/CLIENT-ARCHITECTURE.md', 'docs/00-overview/STANDALONE-CLIENT.md', 'docs/00-overview/MEMORY.md', 'docs/00-overview/Mission.md', 'skills/zff-client/references/TOOL-PROTOCOL.md', 'skills/zff-client/references/TOOL-CATALOG.md', 'skills/zff-client/references/CLI-REPL.md', 'skills/zff-client/references/AI-PLAYER-MANUAL.md']
for (const f of active) {
  const text = fs.readFileSync(resolveDocPath(f), 'utf8')
  check(`${f} has no mcp__mc__`, !text.includes('mcp__mc__'))
}
for (const f of ['docs/README.md', 'docs/00-overview/CLIENT-ARCHITECTURE.md', 'docs/00-overview/STANDALONE-CLIENT.md', 'docs/00-overview/MEMORY.md', 'skills/zff-client/SKILL.md']) {
  const file = resolveDocPath(f)
  const text = fs.readFileSync(file, 'utf8')
  const links = [...text.matchAll(/\]\(([^)#]+\.md)(?:#[^)]*)?\)/g)].map((m) => m[1]).filter((x) => !/^https?:/.test(x))
  for (const link of links) {
    const target = path.resolve(path.dirname(file), decodeURIComponent(link))
    check(`${f} link ${link}`, fs.existsSync(target), target)
  }
}

fs.mkdirSync(EVIDENCE, { recursive: true })
fs.writeFileSync(path.join(EVIDENCE, 'doc-check.json'), JSON.stringify({ ok: failures.length === 0, generatedAt: new Date().toISOString(), checks, failures }, null, 2) + '\n')
console.log(`docs check: ${checks.length - failures.length}/${checks.length} passed`)
if (failures.length) {
  for (const f of failures) console.error(`FAIL ${f.name}: ${f.detail || ''}`)
  process.exit(1)
}
