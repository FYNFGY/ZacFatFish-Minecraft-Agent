/**
 * .zpck packages: manifest + declarative tools. Built-in mod tools are shipped as
 * zpck markers; third-party packages can add bridgeTool wrappers.
 *
 * Format:
 *   manifest.json { format:"zpck/1", id, version, requires, tools:[...] }
 *   tools may be {name,builtin:true} or {name,bridgeTool,description,parameters}
 */
import fs from 'node:fs'
import path from 'node:path'

import { readZipEntries } from './zip-reader.mjs'
import { requirementsMatch } from './versions.mjs'

const SAFE = /^[A-Za-z0-9._-]+$/
const MAX_BYTES = 32 * 1024 * 1024

function parseManifest (file) {
  const entries = readZipEntries(file)
  const man = entries.get('manifest.json')
  if (!man) throw new Error('zpck_missing_manifest')
  let m
  try { m = JSON.parse(man.data.toString('utf8')) } catch { throw new Error('zpck_bad_manifest') }
  if (m.format !== 'zpck/1') throw new Error('zpck_bad_format')
  if (!SAFE.test(String(m.id || ''))) throw new Error('zpck_bad_id')
  if (!SAFE.test(String(m.version || ''))) throw new Error('zpck_bad_version')
  if (!Array.isArray(m.tools) || m.tools.length > 500) throw new Error('zpck_bad_tools')
  for (const [name] of entries) {
    if (name.includes('..') || name.startsWith('/') || name.includes('\\')) throw new Error('zpck_path_traversal')
  }
  const tools = []
  for (const t of m.tools) {
    if (!t || !SAFE.test(String(t.name || ''))) throw new Error('zpck_bad_tool_name')
    tools.push({
      name: t.name,
      builtin: t.builtin === true,
      bridgeTool: t.bridgeTool ? String(t.bridgeTool) : null,
      description: String(t.description || ''),
      parameters: t.parameters && typeof t.parameters === 'object' ? t.parameters : { type: 'object', properties: {}, additionalProperties: true },
    })
  }
  return { manifest: m, tools, file, bytes: fs.statSync(file).size }
}

export class ToolPackageManager {
  constructor ({ dirs = [], mods = {} } = {}) {
    this.dirs = dirs.filter(Boolean)
    this.mods = mods || {}
    this.cache = null
    this.errors = []
  }

  setMods (mods) {
    this.mods = mods || {}
    this.cache = null
  }

  scan () {
    const packages = []
    const errors = []
    for (const dir of this.dirs) {
      let files = []
      try {
        files = fs.readdirSync(dir).filter((f) => f.endsWith('.zpck'))
      } catch { continue }
      for (const name of files) {
        const file = path.join(dir, name)
        try {
          const p = parseManifest(file)
          p.active = requirementsMatch(p.manifest.requires, this.mods)
          p.source = dir
          packages.push(p)
        } catch (e) {
          errors.push({ file, error: e.message })
        }
      }
    }
    packages.sort((a, b) => (b.manifest.version || '').localeCompare(a.manifest.version || ''))
    this.cache = { packages, errors }
    this.errors = errors
    return this.cache
  }

  list () {
    const c = this.cache || this.scan()
    return {
      ok: true,
      mods: this.mods,
      packages: c.packages.map((p) => ({
        id: p.manifest.id, version: p.manifest.version, active: p.active,
        requires: p.manifest.requires || null, tools: p.tools.length, source: p.source, file: path.basename(p.file),
      })),
      errors: c.errors,
    }
  }

  activeTools () {
    const c = this.cache || this.scan()
    const out = new Map()
    for (const p of c.packages) {
      if (!p.active) continue
      for (const t of p.tools) {
        if (out.has(t.name)) continue // first (highest version) wins
        out.set(t.name, { ...t, packageId: p.manifest.id, packageVersion: p.manifest.version })
      }
    }
    return out
  }

  install (file, { force = false } = {}) {
    if (!fs.existsSync(file)) throw new Error('zpck_not_found')
    if (fs.statSync(file).size > MAX_BYTES) throw new Error('zpck_too_large')
    const p = parseManifest(file)
    const targetDir = this.installDir || this.dirs[this.dirs.length - 1]
    fs.mkdirSync(targetDir, { recursive: true })
    const target = path.join(targetDir, `${p.manifest.id}-${p.manifest.version}.zpck`)
    if (fs.existsSync(target) && !force) throw new Error('zpck_already_installed')
    fs.copyFileSync(file, target)
    this.cache = null
    return { ok: true, id: p.manifest.id, version: p.manifest.version, file: target, tools: p.tools.length }
  }

  remove (id, version = null) {
    const c = this.cache || this.scan()
    const writable = new Set(this.dirs.slice(1))
    const hit = c.packages.find((p) => writable.has(p.source) && p.manifest.id === id && (!version || p.manifest.version === version))
    if (!hit) return { ok: false, error: 'package_not_found_or_builtin' }
    fs.rmSync(hit.file, { force: true })
    this.cache = null
    return { ok: true, removed: path.basename(hit.file) }
  }
}
