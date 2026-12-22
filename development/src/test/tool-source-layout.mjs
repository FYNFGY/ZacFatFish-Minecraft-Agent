#!/usr/bin/env node
/**
 * Tool source layout contract (2026-11):
 *   <mod id>/{action/{combat,survival,pathing},perception/{environment,self},base}
 *   129 primitive source files, plus transaction root.
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = 'D:/mc/ZFF MC Agent Development/development/src'
const TOOLS = path.join(ROOT, 'src/plugin/zff-mc/src/tool-core/tools')
const failures = []
const check = (name, ok, detail = '') => { if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ''}`) }

const files = []
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.endsWith('.mjs') && e.name !== 'index.mjs' && e.name !== '_context.mjs') files.push(p)
  }
}
walk(TOOLS)
check('129 primitive files', files.length === 129, String(files.length))

for (const rel of [
  'minecraft/action/combat', 'minecraft/action/survival', 'minecraft/action/pathing',
  'minecraft/perception/environment', 'minecraft/perception/self', 'minecraft/base',
  'create/action', 'create/perception', 'jei/perception', 'minecraft/base/transaction',
]) {
  const d = path.join(TOOLS, rel)
  check(`category ${rel}`, fs.existsSync(d) && fs.readdirSync(d).some((x) => x.endsWith('.mjs')), rel)
  }
for (const old of ['standalone', 'dependent', 'mods']) check(`old category gone: ${old}`, !fs.existsSync(path.join(TOOLS, old)))

const rootFiles = fs.readdirSync(path.join(ROOT, 'src/plugin/zff-mc/src/root-tools')).filter((f) => f.endsWith('.mjs') && !['index.mjs','_shared.mjs'].includes(f))
check('11 root tool files', rootFiles.length === 11, String(rootFiles.length))

const catalog = JSON.parse(fs.readFileSync(path.join(TOOLS, 'catalog.json'), 'utf8'))
check('catalog count 129', catalog.count === 129, String(catalog.count))
check('catalog has modId/category', catalog.tools.every((t) => t.modId && t.category), '')
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8')
  check(`${path.relative(TOOLS, f)} one reg`, (src.match(/^\s*reg\(/gm) || []).length === 1)
}

if (failures.length) {
  console.error('❌ tool layout failures:')
  for (const f of failures) console.error(' - ' + f)
  process.exit(1)
}
console.log(`tool layout OK: ${files.length} primitives; catalog 129; mod/primitive structure`)
