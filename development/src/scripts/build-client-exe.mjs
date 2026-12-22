#!/usr/bin/env node
/**
 * Build real Windows executables in src/client/bin.
 * They are thin native launchers for the Node client/debugger; node.exe is
 * copied beside them by default so the bin directory is self-contained.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = 'D:/mc/ZFF MC Agent Development/development/src'
const BIN = path.join(ROOT, 'src/client/bin')
const CSC = 'C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe'
const SOURCE = path.join(BIN, 'zff-launcher.cs')
const copyNode = !process.argv.includes('--no-node')

if (process.platform !== 'win32') {
  console.error('Windows exe build requires Windows/csc.exe')
  process.exit(1)
}
if (!fs.existsSync(CSC)) {
  console.error('csc.exe not found: ' + CSC)
  process.exit(1)
}
if (!fs.existsSync(SOURCE)) {
  console.error('launcher source missing: ' + SOURCE)
  process.exit(1)
}

for (const name of ['zff-client', 'zff-debug']) {
  const out = path.join(BIN, `${name}.exe`)
  execFileSync(CSC, ['/nologo', '/target:exe', '/optimize+', `/out:${out}`, SOURCE], { stdio: 'inherit' })
  console.log(`exe: ${out}`)
}

if (copyNode) {
  const node = process.execPath
  const target = path.join(BIN, 'node.exe')
  if (path.resolve(node) !== path.resolve(target)) fs.copyFileSync(node, target)
  console.log(`node: ${target}`)
}

for (const name of ['zff-client.exe', 'zff-debug.exe']) {
  const p = path.join(BIN, name)
  console.log(`${name}: ${fs.statSync(p).size} bytes`)
}
