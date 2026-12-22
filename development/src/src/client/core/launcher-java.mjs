/**
 * Direct Java launcher. It is the normal-window provider and the credential path
 * for official accounts. HMC is preferred for true headless clients on Windows.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

function readJson (p) {
  return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''))
}

function libraryKey (lib) {
  const parts = String(lib?.name || '').split(':')
  return parts.length >= 2 ? `${parts[0]}:${parts[1]}:${parts[3] || ''}` : String(lib?.name || lib?.downloads?.artifact?.path || '')
}

function uniqueLibraries (libs) {
  const seen = new Set()
  const out = []
  for (const lib of libs || []) {
    const key = libraryKey(lib)
    if (key && seen.has(key)) continue
    if (key) seen.add(key)
    out.push(lib)
  }
  return out
}

function mergeVersion (base, child) {
  const libs = uniqueLibraries([...(base.libraries || []), ...(child.libraries || [])])
  const jvm = [...(base.arguments?.jvm || []), ...(child.arguments?.jvm || [])]
  const game = [...(base.arguments?.game || []), ...(child.arguments?.game || [])]
  return {
    ...base,
    ...child,
    libraries: libs,
    arguments: (jvm.length || game.length) ? { jvm, game } : undefined,
    assetIndex: child.assetIndex || base.assetIndex,
    assets: child.assets || base.assets,
    mainClass: child.mainClass || base.mainClass,
  }
}

export function loadVersion (gameDir, version) {
  const dir = path.join(gameDir, 'versions', version)
  const file = path.join(dir, `${version}.json`)
  const child = readJson(file)
  if (child.inheritsFrom) {
    const parent = readJson(path.join(gameDir, 'versions', child.inheritsFrom, `${child.inheritsFrom}.json`))
    return mergeVersion(parent, child)
  }
  return child
}

function ruleOk (rule) {
  if (!rule) return true
  if (rule.action === 'allow') {
    if (!rule.os) return true
    return rule.os.name === (process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux')
  }
  if (rule.action === 'disallow') {
    if (!rule.os) return false
    return !(rule.os.name === (process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux'))
  }
  return true
}

function argAllowed (arg) {
  if (typeof arg === 'string') return true
  if (!arg || typeof arg !== 'object') return false
  if (!arg.rules) return true
  return arg.rules.every(ruleOk)
}

function expand (s, vars) {
  return String(s).replace(/\$\{([^}]+)\}/g, (_, k) => vars[k] ?? '')
}

export function buildJavaCommand ({ gameDir, baseDir = null, version, account, javaPath = 'java', memoryMb = 4096, headless = false, extraJvm = [], extraGameArgs = [] } = {}) {
  const root = path.resolve(baseDir || gameDir)
  const instanceDir = path.resolve(gameDir)
  const v = loadVersion(root, version)
  const assetIndex = v.assetIndex?.id || v.assets || 'legacy'
  const assetsDir = path.join(root, 'assets')
  const versionDir = path.join(root, 'versions', version)
  const pclNatives = path.join(versionDir, `${version}-natives`)
  const nativesDir = fs.existsSync(pclNatives) ? pclNatives : path.join(versionDir, 'natives')
  const cp = []
  const cpSeen = new Set()
  for (const lib of v.libraries || []) {
    if (lib.rules && !lib.rules.every(ruleOk)) continue
    const rel = lib.downloads?.artifact?.path || (lib.name || '').split(':').length >= 3
      ? lib.downloads?.artifact?.path
      : null
    if (rel) {
      const p = path.join(root, 'libraries', rel)
      if (fs.existsSync(p) && !cpSeen.has(p)) { cpSeen.add(p); cp.push(p) }
    }
  }
  const vars = {
    auth_player_name: account.username,
    version_name: version,
    game_directory: instanceDir,
    assets_root: assetsDir,
    assets_index_name: assetIndex,
    auth_uuid: account.uuid,
    auth_access_token: account.accessToken,
    user_type: account.userType || (account.mode === 'official' ? 'msa' : 'legacy'),
    version_type: 'release',
    user_properties: '{}',
    natives_directory: nativesDir,
    launcher_name: 'zff-client',
    launcher_version: '0.1.0',
    classpath: cp.join(path.delimiter),
    classpath_separator: path.delimiter,
    library_directory: path.join(root, 'libraries'),
  }
  const jvm = []
  if (headless) jvm.push('-Djava.awt.headless=true')
  jvm.push(`-Xmx${memoryMb}M`, '-Dfile.encoding=UTF-8')
  for (const a of v.arguments?.jvm || []) {
    if (!argAllowed(a)) continue
    for (const s of Array.isArray(a) ? a : [a]) if (typeof s === 'string') jvm.push(expand(s, vars))
  }
  if (!jvm.some((x) => x.startsWith('-cp') || x === '-classpath')) jvm.push('-cp', vars.classpath)
  for (const x of extraJvm) jvm.push(String(x))
  const gameArgs = []
  const rawGame = v.arguments?.game || (v.minecraftArguments ? v.minecraftArguments.split(/\s+/) : [])
  for (const a of rawGame) {
    if (!argAllowed(a)) continue
    for (const s of Array.isArray(a) ? a : [a]) if (typeof s === 'string') gameArgs.push(expand(s, vars))
  }
  const extra = (extraGameArgs || []).map(String).filter(Boolean)
  return { command: javaPath, args: [...jvm, v.mainClass, ...gameArgs, ...extra], version: v, nativesDir }
}

export class JavaLauncher {
  constructor ({ onExit = null } = {}) {
    this.child = null
    this.onExit = onExit
    this.info = null
  }

  async launch ({ gameDir, baseDir = null, version, account, javaPath = 'java', memoryMb = 4096, headless = false, extraJvm = [], extraGameArgs = [], logFile = null } = {}) {
    const built = buildJavaCommand({ gameDir, baseDir, version, account, javaPath, memoryMb, headless, extraJvm, extraGameArgs })
    const out = logFile ? fs.openSync(logFile, 'a') : 'ignore'
    const child = spawn(built.command, built.args, {
      cwd: gameDir,
      windowsHide: true,
      detached: false,
      stdio: ['ignore', out, out],
    })
    this.child = child
    this.info = { pid: child.pid, command: built.command, args: built.args, version, headless }
    child.on('exit', (code, signal) => {
      this.child = null
      try { this.onExit?.({ code, signal, ...this.info }) } catch { /* ignore */ }
    })
    if (logFile) { try { fs.closeSync(out) } catch { /* ignore */ } }
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(), 3000)
      child.once('spawn', () => { clearTimeout(timer); resolve() })
      child.once('error', (e) => { clearTimeout(timer); reject(e) })
    })
    return { provider: 'java', ...this.info, headlessNote: headless ? 'direct Java headless may need HMC/LWJGL patches' : null }
  }

  async stop () {
    if (!this.child) return { ok: true, stopped: false }
    const pid = this.child.pid
    this.child.kill()
    return { ok: true, stopped: true, pid }
  }
}
