#!/usr/bin/env node
/**
 * Build built-in mod tool packages. Each package is a manifest + source copies;
 * the standalone client gates the built-in handlers by these manifests.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { zipDirSync } from './zip.mjs'

const ROOT = 'D:/mc/ZFF MC Agent Development/development/src'
const CATALOG = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/plugin/zff-mc/src/tool-core/tools/catalog.json'), 'utf8'))
const TOOLS = path.join(ROOT, 'src/plugin/zff-mc/src/tool-core/tools')
const OUT = path.join(ROOT, 'src/client/zpck')
fs.mkdirSync(OUT, { recursive: true })

const PACKAGES = {
  create: { version: '6.0.0', requires: { modId: 'create', version: '>=6.0.0 <7.0.0' } },
  jei: { version: '19.0.0', requires: { modId: 'jei', version: '>=19.0.0 <20.0.0' } },
  xaero: { version: '24.0.0', requires: { modId: 'xaero', version: '>=24.0.0' } },
}

for (const [id, meta] of Object.entries(PACKAGES)) {
  const tools = CATALOG.tools.filter((t) => t.modId === id)
  if (!tools.length) continue
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), `zpck-${id}-`))
  const manifest = {
    format: 'zpck/1',
    id,
    version: meta.version,
    requires: meta.requires,
    tools: tools.map((t) => ({ name: t.name, builtin: true })),
  }
  fs.writeFileSync(path.join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  for (const t of tools) {
    const src = path.join(TOOLS, t.path)
    const dst = path.join(stage, 'tools', path.basename(t.path))
    fs.mkdirSync(path.dirname(dst), { recursive: true })
    fs.copyFileSync(src, dst)
  }
  const file = path.join(OUT, `${id}+${meta.version}.zpck`)
  const r = zipDirSync(stage, file)
  fs.rmSync(stage, { recursive: true, force: true })
  console.log(`${file}: ${r.files} files`)
}
