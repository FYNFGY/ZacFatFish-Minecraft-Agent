/**
 * Standalone ZFF client paths. The client can run without DSH.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export function clientHome (env = process.env) {
  if (env.ZFF_CLIENT_HOME) return path.resolve(env.ZFF_CLIENT_HOME)
  if (process.platform === 'win32') {
    const local = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
    return path.join(local, 'zff-client')
  }
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'zff-client')
  const xdg = env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state')
  return path.join(xdg, 'zff-client')
}

export function ensureDir (d) {
  fs.mkdirSync(d, { recursive: true })
  return d
}

export function clientPaths ({ home = clientHome(), workspace = process.cwd() } = {}) {
  return {
    home: ensureDir(home),
    leases: ensureDir(path.join(home, 'leases')),
    runtime: ensureDir(path.join(home, 'runtime')),
    sessions: ensureDir(path.join(home, 'sessions')),
    packages: ensureDir(path.join(home, 'zpck')),
    workspace: path.resolve(workspace),
    token: path.join(home, 'api-token'),
    endpoint: path.join(home, 'client.json'),
    log: path.join(home, 'client.log'),
  }
}

export function readOrCreateToken (file) {
  try {
    const t = fs.readFileSync(file, 'utf8').trim()
    if (t) return t
  } catch { /* create */ }
  const token = Array.from({ length: 32 }, () => Math.floor(Math.random() * 256).toString(16).padStart(2, '0')).join('')
  fs.writeFileSync(file, token + '\n', { encoding: 'utf8', mode: 0o600 })
  return token
}
