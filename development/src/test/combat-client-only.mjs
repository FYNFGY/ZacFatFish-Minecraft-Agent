#!/usr/bin/env node
/**
 * Client-only combat boundary.
 *
 * The combat tools must run on a normal client connected to a server that does NOT have the
 * Bridge mod installed. Therefore combat source files may use LocalPlayer, vanilla packets and
 * Minecraft.gameMode, but never the integrated-server shortcut (`getSingleplayerServer` /
 * `ServerPlayer`).
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = 'D:/mc/ZFF MC Agent Development/development/src'
const SRC = path.join(ROOT, 'src', 'mod', 'mod-mdk', 'src', 'main', 'java', 'dev', 'mcp', 'bridge')
const FILES = [
  'CombatUtil.java',
  'CombatBehaviorJob.java',
  'KillTargetCloseJob.java',
  'KillTargetFarJob.java',
  'CombatJob.java',
]
const FORBIDDEN = /\bgetSingleplayerServer\b|\bServerPlayer\b/
const hits = []
for (const name of FILES) {
  const p = path.join(SRC, name)
  if (!fs.existsSync(p)) continue
  const text = fs.readFileSync(p, 'utf8')
  // Strip comments so explanatory prose does not count as a server dependency.
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  const m = code.match(FORBIDDEN)
  if (m) hits.push(`${name}: ${m[0]}`)
}
if (hits.length) {
  console.error('❌ combat source uses integrated server APIs:\n' + hits.join('\n'))
  process.exit(1)
}
console.log(`client-only combat OK: ${FILES.length} files, 0 getSingleplayerServer/ServerPlayer references`)
