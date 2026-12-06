/**
 * ZFF MC / src/loop/session-memory.mjs
 *
 * Portable, text-only memory owned by the plugin, not by the game/mod.
 * One Markdown file per DSH session: <workspace>/.zff/sessions/<sessionId>.md
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const MAX_BYTES = 128 * 1024

export class SessionMemory {
  constructor ({ workspace, sessionId, dir = null } = {}) {
    this.workspace = path.resolve(workspace || process.cwd())
    this.dir = dir || path.join(this.workspace, '.zff', 'sessions')
    const safe = String(sessionId || 'default').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120) || 'default'
    this.file = path.join(this.dir, `${safe}.md`)
  }

  ensure () {
    fs.mkdirSync(this.dir, { recursive: true })
    if (!fs.existsSync(this.file)) {
      fs.writeFileSync(this.file, [
        '# ZFF session memory',
        '',
        `- session: ${path.basename(this.file, '.md')}`,
        `- created: ${new Date().toISOString()}`,
        '',
        '## Goals',
        '',
        '## Facts / coordinates',
        '',
        '## Open questions',
        '',
      ].join('\n'), 'utf8')
    }
    return this.file
  }

  hasFile () {
    return fs.existsSync(this.file)
  }

  read () {
    this.ensure()
    const text = fs.readFileSync(this.file, 'utf8')
    return { ok: true, sessionId: path.basename(this.file, '.md'), file: this.file, bytes: Buffer.byteLength(text), content: text, meaningful: this.meaningful(text) }
  }

  meaningful (text) {
    return String(text || '').split(/\r?\n/).some((line) => {
      const s = line.trim()
      if (!s) return false
      if (s.startsWith('#')) return false
      if (/^- (session|created):/.test(s)) return false
      return true
    })
  }

  write (content, mode = 'replace') {
    this.ensure()
    const text = String(content ?? '')
    if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) throw new Error('memory exceeds 128 KiB')
    let next = text
    if (mode === 'append') {
      const old = fs.readFileSync(this.file, 'utf8')
      next = old.trimEnd() + '\n\n' + text.trim() + '\n'
    }
    const tmp = this.file + '.tmp-' + crypto.randomBytes(4).toString('hex')
    fs.writeFileSync(tmp, next, 'utf8')
    fs.renameSync(tmp, this.file)
    return { ok: true, sessionId: path.basename(this.file, '.md'), file: this.file, bytes: Buffer.byteLength(next), mode }
  }

  list () {
    this.ensure()
    const files = fs.readdirSync(this.dir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.md'))
      .map((e) => {
        const p = path.join(this.dir, e.name)
        const st = fs.statSync(p)
        return { name: e.name, bytes: st.size, modified: st.mtimeMs }
      })
    return { ok: true, dir: this.dir, files, count: files.length }
  }
}
