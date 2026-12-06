#!/usr/bin/env node
/** Generate the static tool manifest from the runtime registry (single source). */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createToolRuntime } from '../src/plugin/zff-mc/src/tool-core/runtime.mjs'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const rt = createToolRuntime({ workspace: ROOT })
const manifest = rt.manifest()
const out = path.join(ROOT, 'src', 'plugin', 'zff-mc', 'src/tool-core/tools.manifest.json')
fs.writeFileSync(out, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
console.log(`wrote ${out} (${manifest.toolCount} tools)`)
