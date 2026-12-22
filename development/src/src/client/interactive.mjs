/**
 * Interactive CLI (WSL-like): zff-client --
 *
 * One long-lived client/session, one command at a time. Tool calls keep their
 * task/job alive between commands; this is deliberately not one-shot.
 */
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'

import { ClientApi, discover } from './sdk.mjs'
import { parseToolInvocation } from './cli-command.mjs'
import { ZffClient } from './core/client.mjs'
import { startServer } from './core/server.mjs'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export function splitLine (line) {
  const out = []; let cur = ''; let quote = null
  for (let i = 0; i < String(line || '').length; i++) {
    const c = line[i]
    if (quote) {
      if (c === quote) { quote = null; continue }
      if (c === '\\' && quote === '"' && (line[i + 1] === '"' || line[i + 1] === '\\')) { cur += line[++i]; continue }
      cur += c
      continue
    }
    if (c === '"' || c === "'") { quote = c; continue }
    if (/\s/.test(c)) { if (cur) { out.push(cur); cur = '' } continue }
    cur += c
  }
  if (quote) throw new Error('unterminated_quote')
  if (cur) out.push(cur)
  return out
}

function getFlag (tokens, name, defaultValue = null) {
  const i = tokens.indexOf(name)
  return i >= 0 && tokens[i + 1] ? tokens[i + 1] : defaultValue
}
function hasFlag (tokens, name) { return tokens.includes(name) }
function getNumber (tokens, name, defaultValue) {
  const raw = getFlag(tokens, name)
  const n = Number(raw)
  return Number.isFinite(n) ? n : defaultValue
}

function readArgs (tokens) {
  const file = getFlag(tokens, '--args-file')
  const raw = getFlag(tokens, '--args')
  if (file) {
    const p = path.resolve(file)
    let text
    try { text = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '') } catch (e) { throw new Error(`args_file_not_found: ${p}: ${e.message}`) }
    try { return JSON.parse(text) } catch (e) { throw new Error(`args_file_bad_json: ${p}: ${e.message}`) }
  }
  if (!raw) return {}
  try { return JSON.parse(raw) } catch (e) { throw new Error(`bad_args_json: ${e.message}`) }
}

function summarizeState (state) {
  if (!state) return null
  return {
    pos: state.pos ?? null,
    hp: state.hp ?? null,
    food: state.food ?? null,
    dimension: state.dimension ?? null,
    inventoryUsed: state.inventory?.usedSlots ?? null,
    nearby: state.nearby ?? null,
    time: state.time ?? null,
    weather: state.weather ?? null,
  }
}

export async function waitFor (api, first, { wait = true, timeoutMs = 180_000 } = {}) {
  if (!wait) return first
  const deadline = Date.now() + timeoutMs
  let r = first
  let taskId = r?.taskId || null
  while (taskId && r?.state && !['done', 'failed', 'cancelled'].includes(r.state)) {
    if (Date.now() > deadline) {
      try { await api.cancel(taskId) } catch { /* ignore */ }
      return { ...r, timeout: true, note: 'task_timeout_cancelled' }
    }
    await sleep(250)
    try { r = await api.task(taskId) } catch (e) { return { ...r, error: { code: e.code || 'task_error', message: e.message } } }
  }
  let value = r?.result ?? r
  // Canonical action envelopes can carry the job under result.value; CLI must
  // still wait for it instead of returning a queued job immediately.
  const jobId = r?.jobId || value?.jobId || value?.value?.jobId
  if (jobId) {
    const job = jobId
    let j = null
    while (Date.now() <= deadline) {
      try { j = await api.call('job_status', { jobId }) } catch (e) { return { ...r, error: { code: e.code || 'job_error', message: e.message } } }
      const candidates = [j?.result?.value, j?.result, j?.job, j?.value, j]
      const jv = candidates.find((x) => x && typeof x === 'object' && (x.state || x.job?.state)) || j
      const js = jv?.state || jv?.job?.state || jv?.value?.state
      if (js && ['done', 'failed', 'cancelled'].includes(js)) break
      if (js == null && j?.ok === true && j?.state === 'done' && !j?.jobId && !j?.result?.jobId) break
      await sleep(500)
    }
    if (Date.now() > deadline) {
      try { await api.call('job_cancel', { jobId }) } catch { /* ignore */ }
      return { ...r, timeout: true, note: 'job_timeout_cancelled' }
    }
    if (taskId) {
      let fresh = null
      // The runtime watcher refreshes the task after the job terminal state. Give it
      // a moment, then make the drop result explicit if the watcher was too slow.
      for (let i = 0; i < 4; i++) {
        await sleep(i === 0 ? 300 : 500)
        try { fresh = await api.task(taskId) } catch { fresh = null }
        if (fresh?.delta?.drops && fresh.delta.drops.pending !== true) break
      }
      if (fresh) {
        if (fresh?.delta?.drops?.pending === true) {
          try {
            const q = await api.call('query_entities', { radius: 16 })
            const list = Array.isArray(q?.entities) ? q.entities.filter((e) => /:item$|^item$/i.test(String(e?.type || ''))) : []
            fresh.delta = { ...(fresh.delta || {}), drops: { ok: true, none: list.length === 0, items: list } }
          } catch { /* keep pending */ }
        }
        // Task-status envelopes keep the enriched result under `result`; promote the
        // fields an agent needs so a waited call looks like the original call response.
        const inner = fresh.result && typeof fresh.result === 'object' ? fresh.result : {}
        const merged = { ...fresh }
        if (inner.stateSnapshot) merged.stateSnapshot = inner.stateSnapshot
        if (inner.delta) merged.delta = inner.delta
        if (inner.value !== undefined) merged.result = inner.value
        if (inner.error) merged.error = inner.error
        if (Array.isArray(inner.infoTxt)) merged.infoTxt = inner.infoTxt
        return { ...merged, job: j }
      }
    }
    return { ...r, job: j }
  }
  return r
}

async function openSession ({ home, workspace, stateDir }) {
  try {
    const api = new ClientApi({ home })
    await api.status()
    return { api, owned: false }
  } catch { /* start own server below */ }

  const client = new ZffClient({ home, workspace, stateDir })
  await client.init()
  const srv = await startServer({ client, home, port: 0 })
  return { api: new ClientApi({ home }), owned: true, client, srv }
}

function helpText () {
  return `commands:
  help
  status
  instances
  connect <instance-id>
  disconnect
  tools
  call <tool> [--args JSON | --args-file FILE] [--no-wait] [--timeout SEC]
  <tool> [key=value ...] [--force] [--no-wait] [--timeout SEC]
          direct tool command, e.g. >>> collect_item minecraft:oak_log radius=8
          names follow the tools naming scheme; --force bypasses lava/deep-drop guard
  observe
  tasks
  task <taskId>
  cancel <taskId>
  wait [--seconds N]
  mods
  packages
  install <path.zpck>
  launch [--provider java|hmc|exec] [--version V] [--game-dir DIR] [--profile P] [--headed|--headless] [--offline|--official] [--username NAME] [--account NAME] [--args-file JSON]
  game
  stop
  stop_all
  exit | quit
`
}

export async function runInteractive ({ home, workspace, stateDir, json = false, autoConnect = true } = {}) {
  const session = await openSession({ home, workspace, stateDir })
  const { api } = session
  let closed = false
  const out = (v) => console.log(json ? JSON.stringify(v) : JSON.stringify(v, null, 2))

  if (autoConnect) {
    try {
      const s = await api.status()
      if (!s.connected) {
        const r = await api.instances()
        const list = (r.instances || []).filter((i) => i.live && !i.occupied)
        if (list.length === 1) await api.connect(list[0].id)
      }
    } catch { /* leave to the user */ }
  }

  const close = async () => {
    if (closed) return
    closed = true
    try { if (session.owned) await session.srv.close() } catch { /* ignore */ }
    try { if (session.owned) await session.client.close() } catch { /* ignore */ }
  }

  const run = async (line) => {
    const tokens = splitLine(line)
    if (!tokens.length) return
    const command = tokens[0].toLowerCase()
    if (command === 'exit' || command === 'quit') {
      await close()
      process.exit(0)
    }
    if (command === 'help') return out({ ok: true, help: helpText() })
    if (command === 'status') return out(await api.status())
    if (command === 'instances') return out(await api.instances())
    if (command === 'connect') {
      return out(await api.connect(tokens[1] || getFlag(tokens, '--instance')))
    }
    if (command === 'disconnect') return out(await api.disconnect())
    if (command === 'tools') return out(await api.tools())
    if (command === 'observe') return out(await api.observe())
    if (command === 'tasks') return out(await api.tasks())
    if (command === 'task') return out(await api.task(tokens[1]))
    if (command === 'cancel') return out(await api.cancel(tokens[1]))
    if (command === 'wait') {
      const seconds = getNumber(tokens, '--seconds', 10)
      return out(await api.waitEvent({ timeoutSeconds: seconds }))
    }
    if (command === 'mods') return out(await api.mods())
    if (command === 'packages') return out(await api.packages())
    if (command === 'install') return out(await api.installPackage(tokens[1]))
    if (command === 'game') return out(await api.game())
    if (command === 'stop') return out(await api.stopGame())
    if (command === 'stop_all') return out(await api.call('stop_all', {}, {}))
    if (command === 'call') {
      const name = tokens[1]
      if (!name) throw new Error('call needs a tool name')
      const args = readArgs(tokens)
      const first = await api.call(name, args)
      const result = await waitFor(api, first, {
        wait: !hasFlag(tokens, '--no-wait'),
        timeoutMs: getNumber(tokens, '--timeout', 180) * 1000,
      })
      return out(result)
    }
    if (command === 'launch') {
      const fromFile = getFlag(tokens, '--args-file')
        ? readArgs(tokens)
        : {}
      const opts = {
        ...fromFile,
        provider: getFlag(tokens, '--provider', fromFile.provider || 'java'),
        version: getFlag(tokens, '--version', fromFile.version || null),
        gameDir: getFlag(tokens, '--game-dir', fromFile.gameDir || null),
        baseDir: getFlag(tokens, '--base-dir', fromFile.baseDir || null),
        server: getFlag(tokens, '--server', fromFile.server || null),
        extraGameArgs: getFlag(tokens, '--server', fromFile.server || null) ? ['--quickPlayMultiplayer', getFlag(tokens, '--server', fromFile.server || null)] : [],
        profile: getFlag(tokens, '--profile', fromFile.profile || null),
        headless: !hasFlag(tokens, '--headed'),
        connect: !hasFlag(tokens, '--no-connect'),
        mode: hasFlag(tokens, '--official') ? 'official' : 'offline',
        username: getFlag(tokens, '--username', fromFile.username || null),
        account: getFlag(tokens, '--account', fromFile.account || null),
        memoryMb: getNumber(tokens, '--memory', fromFile.memoryMb || 4096),
      }
      if (opts.mode === 'offline' && !opts.username && !opts.account) delete opts.username
      return out(await api.launchGame(opts))
    }
    // Python-like fallback: an unknown command is a tool command, not a CLI error.
    // Command names follow the tools naming scheme; positional args are mapped for
    // the common tool shapes, and --force is forwarded to the Bridge safety guard.
    {
      const base = hasFlag(tokens, '--args-file') ? readArgs(tokens) : {}
      const invocation = parseToolInvocation([tokens[0], ...tokens.slice(1)], base)
      const first = await api.call(invocation.tool, invocation.args)
      return out(await waitFor(api, first, {
        wait: !hasFlag(tokens, '--no-wait'),
        timeoutMs: getNumber(tokens, '--timeout', 180) * 1000,
      }))
    }
  }

  const prompt = !json && process.stdin.isTTY ? '>>> ' : ''
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY && !json), prompt })
  let chain = Promise.resolve()
  const enqueue = (line) => {
    chain = chain.then(async () => {
      const text = String(line || '').trim()
      if (!text) return
      try { await run(text) } catch (e) { out({ ok: false, error: e.code || 'cli_error', message: e.message }) }
      if (prompt) rl.prompt()
    })
  }
  rl.on('line', enqueue)
  rl.on('SIGINT', () => { if (prompt) { process.stdout.write('\n'); rl.prompt() } })
  rl.on('close', () => {
    void chain.finally(async () => { await close(); process.exit(0) })
  })
  if (prompt) rl.prompt()
  await new Promise(() => {}) // keep session alive until exit/EOF
}

export async function discoverOrNull (home) {
  try { return discover({ home }) } catch { return null }
}
