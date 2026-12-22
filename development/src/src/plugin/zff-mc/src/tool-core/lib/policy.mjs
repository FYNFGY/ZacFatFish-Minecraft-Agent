/**
 * Central security policy (MF-20).
 *
 * Keep these checks pure and reusable: tool handlers call them, tests can call them without a
 * Minecraft client. They are intentionally conservative by default; explicit allowlists can
 * opt into broader behavior.
 */
import path from 'node:path'

const DANGEROUS_COMMAND = /^\s*\/?(give|tp|teleport|gamemode|kill|op|deop|ban|pardon|setblock|fill|summon|effect|enchant|time|weather|difficulty|spawnpoint|setworldspawn|execute|function|reload|stop)\b/i
const PRIVATE_HOST = /^(localhost|127\.|0\.0\.0\.0$|\[?::1\]?$|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i
const TOKEN_RE = /\b(Bearer\s+)[A-Za-z0-9._~+\/=-]{12,}/gi
const SECRET_RE = /\b(?:token|secret|password|authorization)\s*[:=]\s*["']?[A-Za-z0-9._~+\/=-]{8,}["']?/gi

export function canRunCommand (command, { allowDangerous = false, allowlist = [] } = {}) {
  const cmd = String(command || '').trim().replace(/^\/+/, '')
  if (!cmd) return { ok: false, error: 'command_empty', message: 'empty command' }
  const name = cmd.split(/\s+/)[0].toLowerCase()
  if (allowlist.includes(name)) return { ok: true, command: cmd, allowedBy: 'allowlist' }
  if (DANGEROUS_COMMAND.test(cmd) && !allowDangerous) {
    return { ok: false, error: 'command_not_allowed', message: `command /${name} is disabled by policy` }
  }
  return { ok: true, command: cmd }
}

export function canFetchUrl (url, { allowDomains = ['*'], allowPrivate = false, allowHttp = true } = {}) {
  let u
  try { u = new URL(String(url)) } catch { return { ok: false, error: 'url_invalid', message: 'invalid URL' } }
  if (!['http:', 'https:'].includes(u.protocol)) return { ok: false, error: 'url_scheme', message: 'only http(s) URLs are allowed' }
  if (!allowHttp && u.protocol === 'http:') return { ok: false, error: 'url_scheme', message: 'http is disabled' }
  if (u.username || u.password) return { ok: false, error: 'url_credentials', message: 'URL credentials are not allowed' }
  const host = u.hostname.toLowerCase()
  if (!allowPrivate && PRIVATE_HOST.test(host)) return { ok: false, error: 'url_private', message: 'private/local URLs are not allowed' }
  const allowed = allowDomains.includes('*') || allowDomains.some((d) => d === host || (d.startsWith('*.') && host.endsWith(d.slice(1))))
  if (!allowed) return { ok: false, error: 'url_domain', message: `domain not allowed: ${host}` }
  return { ok: true, url: u.toString(), host }
}

export function safeFilename (name, fallback = 'download.nbt') {
  const s = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').trim()
  const cut = s.slice(0, 160)
  return cut && cut !== '.' && cut !== '..' ? cut : fallback
}

export function canWritePath (candidate, roots) {
  const p = String(candidate || '')
  if (!p) return { ok: false, error: 'path_empty' }
  if (/[\u0000]/.test(p)) return { ok: false, error: 'path_nul' }
  const resolved = path.resolve(p)
  for (const root of roots || []) {
    const r = path.resolve(String(root))
    const rel = path.relative(r, resolved)
    if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) return { ok: true, path: resolved }
  }
  return { ok: false, error: 'path_outside', path: resolved }
}

export function redactToken (text) {
  return String(text ?? '')
    .replace(TOKEN_RE, '$1[REDACTED]')
    .replace(SECRET_RE, (m) => m.replace(/[:=]\s*["']?[^"']+["']?$/, ': [REDACTED]'))
}

export function canAdminShutdown (sender, admins = []) {
  const s = String(sender || '').toLowerCase()
  return !!s && (admins || []).some((a) => String(a).toLowerCase() === s)
}
