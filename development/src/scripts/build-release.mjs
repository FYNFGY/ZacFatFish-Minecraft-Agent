#!/usr/bin/env node
/**
 * Build release artifacts for the current client:
 *   ZFF Bridge.jar
 *   zff-mc-plugin/ + zff-mc-plugin.zip
 *   release.manifest.json / SHA256SUMS.txt
 *
 * No MCP server, daemon or legacy adapter is produced.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { zipDirSync } from './zip.mjs'

const REPO = path.resolve('D:/mc/ZFF MC Agent Development/development/src')
const RELEASE_DIR = path.resolve(REPO, '..', 'release', 'Ph12')
const OUT = path.resolve(process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : RELEASE_DIR)
const PLUGIN_SRC = path.join(REPO, 'src/plugin/zff-mc')
const MOD_JAR = path.join(REPO, 'src/mod/mod-mdk/build/libs/mcpbridge-0.2.0.jar')
const JAR_FALLBACKS = [
  path.join(RELEASE_DIR, 'ZFF Bridge.jar'),
  path.join(REPO, 'mod/build/libs/mcpbridge-0.2.0.jar'),
]
const sha256 = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const rmrf = (p) => { try { fs.rmSync(p, { recursive: true, force: true }) } catch { /* ignore */ } }

fs.mkdirSync(OUT, { recursive: true })
const jarSrc = [MOD_JAR, ...JAR_FALLBACKS].find((p) => fs.existsSync(p))
if (!jarSrc) { console.error('Bridge jar not found'); process.exit(1) }
const jarOut = path.join(OUT, 'ZFF Bridge.jar')
if (path.resolve(jarSrc) !== path.resolve(jarOut)) fs.copyFileSync(jarSrc, jarOut)
console.log(`jar: ${jarOut} (${sha256(jarOut).slice(0, 16)})`)

const pluginOut = path.join(OUT, 'zff-mc-plugin')
rmrf(pluginOut)
fs.mkdirSync(pluginOut, { recursive: true })
for (const name of ['index.js', 'client.js', 'selfcheck.mjs', 'package.json', 'README.md', 'AI PLAYER MANUEL.md', 'cordis.patch.yml', 'src', 'bin', 'defaults', 'presets', 'locale']) {
  const src = path.join(PLUGIN_SRC, name)
  if (!fs.existsSync(src)) continue
  fs.cpSync(src, path.join(pluginOut, name), { recursive: true })
}
// The slim plugin's zff_client proxy imports the standalone SDK from this path.
const clientOut = path.join(pluginOut, 'src/client')
fs.mkdirSync(clientOut, { recursive: true })
for (const name of ['sdk.mjs', 'cli.mjs', 'interactive.mjs', 'index.mjs', 'core', 'zpck']) {
  const src = path.join(REPO, 'src/client', name)
  if (fs.existsSync(src)) fs.cpSync(src, path.join(clientOut, name), { recursive: true })
}
// Embedded CLI needs the shared engine; the standalone client zip uses the same layout.
fs.cpSync(path.join(PLUGIN_SRC, 'src'), path.join(clientOut, 'vendor/zff-mc/src'), { recursive: true })
// The skill package travels with the plugin so the prompt/manual and skill cannot drift.
rmrf(path.join(pluginOut, 'skills'))
fs.cpSync(path.join(REPO, 'skills'), path.join(pluginOut, 'skills'), { recursive: true })
console.log(`plugin: ${pluginOut}`)

const zip = path.join(OUT, 'zff-mc-plugin.zip')
rmrf(zip)
const zipped = zipDirSync(pluginOut, zip)
console.log(`zip: ${zip} (${(zipped.bytes / 1024 / 1024).toFixed(1)} MB, ${zipped.files} files)`)

const clientDir = path.join(OUT, 'client')
rmrf(clientDir)
fs.cpSync(path.join(REPO, 'src/client'), clientDir, { recursive: true })
// Packaged client carries its own copy of the shared engine.
fs.cpSync(path.join(REPO, 'src/plugin/zff-mc/src'), path.join(clientDir, 'vendor/zff-mc/src'), { recursive: true })
// The client skill ships with the client (and as a top-level file for harness install).
fs.cpSync(path.join(REPO, 'skills'), path.join(clientDir, 'skills'), { recursive: true })
rmrf(path.join(OUT, 'skills'))
fs.cpSync(path.join(REPO, 'skills'), path.join(OUT, 'skills'), { recursive: true })
const clientZip = path.join(OUT, 'zff-client.zip')
rmrf(clientZip)
const clientZipped = zipDirSync(clientDir, clientZip)
console.log(`client zip: ${clientZip} (${(clientZipped.bytes / 1024 / 1024).toFixed(1)} MB, ${clientZipped.files} files)`)

const manifestCount = JSON.parse(fs.readFileSync(path.join(PLUGIN_SRC, 'src/tool-core/tools.manifest.json'), 'utf8')).toolCount
const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'))
const files = ['ZFF Bridge.jar', 'zff-mc-plugin.zip', 'zff-client.zip']
const sums = files.map((f) => `${sha256(path.join(OUT, f))}  ${f}`)
fs.writeFileSync(path.join(OUT, 'SHA256SUMS.txt'), sums.join('\n') + '\n', 'utf8')
const manifest = {
  schema: 1,
  name: 'zff-mc-client',
  version: pkg.version,
  generatedAt: new Date().toISOString(),
  bridge: { file: 'ZFF Bridge.jar', sha256: sha256(jarOut) },
  plugin: { file: 'zff-mc-plugin.zip', sha256: sha256(zip) },
  client: { file: 'zff-client.zip', sha256: sha256(clientZip), bin: 'client/bin/zff-client.exe' },
  skills: { entry: 'skills/zff-client/SKILL.md' },
  cli: { entry: 'src/plugin/zff-mc/src/cli.mjs', version: pkg.version },
  toolCount: manifestCount,
  rootTools: 11,
  install: 'INSTALL.md',
  upgrade: 'UPGRADE.md',
  rollback: 'ROLLBACK.md',
}
fs.writeFileSync(path.join(OUT, 'release.manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8')
console.log(`manifest: ${manifestCount} primitives + 11 root tools`)
