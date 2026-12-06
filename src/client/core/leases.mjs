/**
 * Cross-process game-instance leases. A client claims one Bridge instance before
 * connecting; a second client gets `occupied` instead of silently fighting over it.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

function alive (pid) {
  const n = Number(pid)
  if (!Number.isInteger(n) || n <= 0) return false
  try {
    process.kill(n, 0)
    return true
  } catch (e) {
    return e?.code === 'EPERM'
  }
}

function safe (s) {
  return String(s || 'unknown').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 100)
}

export function instanceKey (inst = {}) {
  return safe(inst.file || inst.path?.split(/[\\/]/).pop() || inst.port || inst.gameDir || 'instance')
}

export class LeaseManager {
  constructor ({ dir, ownerPid = process.pid, ownerId = null } = {}) {
    this.dir = dir
    this.ownerPid = ownerPid
    this.ownerId = ownerId || `pid-${ownerPid}`
    this.held = new Map()
  }

  file (key) {
    return path.join(this.dir, `${safe(key)}.lock`)
  }

  read (key) {
    const f = this.file(key)
    try {
      const data = JSON.parse(fs.readFileSync(f, 'utf8'))
      if (!data || !alive(data.pid)) {
        fs.rmSync(f, { force: true })
        return null
      }
      return data
    } catch {
      return null
    }
  }

  ownerOf (inst) {
    return this.read(instanceKey(inst))
  }

  acquire (inst, meta = {}) {
    const key = instanceKey(inst)
    const existing = this.read(key)
    if (existing) {
      if (existing.ownerId === this.ownerId) return { ok: true, key, owner: existing, reentrant: true }
      return { ok: false, error: 'occupied', key, owner: existing }
    }
    const file = this.file(key)
    let fd = null
    try {
      fd = fs.openSync(file, 'wx', 0o600)
      const data = {
        key,
        pid: this.ownerPid,
        ownerId: this.ownerId,
        host: os.hostname(),
        startedAt: Date.now(),
        port: inst.port ?? null,
        gameDir: inst.gameDir ?? null,
        instanceFile: inst.path ?? inst.file ?? null,
        ...meta,
      }
      fs.writeFileSync(fd, JSON.stringify(data, null, 2) + '\n', 'utf8')
      fs.closeSync(fd)
      this.held.set(key, file)
      return { ok: true, key, owner: data }
    } catch (e) {
      try { if (fd != null) fs.closeSync(fd) } catch { /* ignore */ }
      // Race: another process created it between read() and open(wx).
      if (e?.code === 'EEXIST') {
        const owner = this.read(key)
        return { ok: false, error: 'occupied', key, owner }
      }
      throw e
    }
  }

  release (instOrKey) {
    const key = typeof instOrKey === 'string' ? instOrKey : instanceKey(instOrKey)
    const f = this.file(key)
    try {
      const data = JSON.parse(fs.readFileSync(f, 'utf8'))
      if (data.ownerId !== this.ownerId) return { ok: false, error: 'not_owner', owner: data }
    } catch { /* missing */ }
    try { fs.rmSync(f, { force: true }) } catch { /* ignore */ }
    this.held.delete(key)
    return { ok: true, key }
  }

  releaseAll () {
    for (const [key] of [...this.held]) this.release(key)
  }
}
