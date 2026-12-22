/**
 * Account modes for the standalone launcher.
 *
 * offline  : local username + deterministic UUID.
 * official : injected Microsoft/Minecraft credentials (auth file or explicit args).
 *
 * Full Microsoft device-code OAuth is intentionally not embedded in iteration 2;
 * the launcher accepts credentials exported by an existing launcher, so tokens
 * never have to be re-entered or stored in logs.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'

function offlineUuid (name) {
  const h = crypto.createHash('md5').update(`OfflinePlayer:${name}`).digest('hex')
  const variant = ((parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, '0')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${variant}${h.slice(18, 20)}-${h.slice(20, 32)}`
}

export function loadAccount ({ mode = 'offline', username = null, uuid = null, accessToken = null, authFile = null } = {}) {
  let fileData = {}
  if (authFile) fileData = JSON.parse(fs.readFileSync(authFile, 'utf8'))
  const m = String(mode || fileData.mode || 'offline').toLowerCase()
  if (m === 'offline') {
    const name = String(username || fileData.username || `ZffAI${Math.floor(Math.random() * 9000 + 1000)}`).slice(0, 16)
    return { mode: 'offline', username: name, uuid: uuid || fileData.uuid || offlineUuid(name), accessToken: '0'.repeat(32), userType: 'legacy' }
  }
  if (m === 'official' || m === 'msa') {
    const name = username || fileData.username || fileData.name
    const id = uuid || fileData.uuid
    const token = accessToken || fileData.accessToken || fileData.access_token
    if (!name || !id || !token) throw new Error('official account needs username + uuid + accessToken (or --auth-file)')
    return { mode: 'official', username: String(name), uuid: String(id), accessToken: String(token), userType: 'msa' }
  }
  throw new Error(`unknown account mode: ${mode}`)
}

export function publicAccount (a) {
  return { mode: a.mode, username: a.username, uuid: a.uuid }
}
