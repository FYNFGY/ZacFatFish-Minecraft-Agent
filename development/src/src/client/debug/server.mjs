/**
 * Human debugger server: local GUI + command line + optional LLM loop.
 * The browser never receives the client API token; this server proxies calls.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { ClientApi, discover } from '../sdk.mjs'
import { clientHome, ensureDir } from '../core/paths.mjs'
import { brainFromEnv } from './brain.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const UI = path.join(HERE, 'ui.html')

function json (res, code, body) {
  const text = JSON.stringify(body)
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text), 'cache-control': 'no-store' })
  res.end(text)
}

function body (req) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = []
    req.on('data', (c) => { n += c.length; if (n > 2_000_000) { reject(new Error('too_large')); req.destroy(); return } chunks.push(c) })
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}) } catch { reject(new Error('bad_json')) } })
    req.on('error', reject)
  })
}

function openBrowser (url) {
  try {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { windowsHide: true, detached: true, stdio: 'ignore' }).unref()
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref()
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref()
    return true
  } catch { return false }
}

class ClientManager {
  constructor ({ home, workspace, autoStart }) {
    this.home = home
    this.workspace = workspace
    this.autoStart = autoStart
    this.child = null
    this.lastError = null
  }

  async get () {
    try { return new ClientApi({ home: this.home }) } catch { /* start */ }
    if (!this.autoStart) throw new Error('client_not_running')
    if (!this.child || this.child.exitCode != null) {
      const cli = path.join(HERE, '..', 'cli.mjs')
      const child = spawn(process.execPath, [cli, 'serve', '--home', this.home, '--workspace', this.workspace], {
        windowsHide: true, detached: false, stdio: 'ignore', env: process.env,
      })
      this.child = child
      child.on('exit', () => { this.child = null })
    }
    const deadline = Date.now() + 15_000
    while (Date.now() < deadline) {
      try { return new ClientApi({ home: this.home }) } catch { await new Promise((r) => setTimeout(r, 250)) }
    }
    throw new Error('client_start_timeout')
  }

  close () {
    if (this.child?.pid) { try { this.child.kill() } catch { /* ignore */ } }
    this.child = null
  }
}

export async function startDebugServer ({ home = clientHome(), workspace = process.cwd(), port = 0, autoStart = true, brain = null, open = true } = {}) {
  home = ensureDir(home)
  const clients = new ClientManager({ home, workspace, autoStart })
  const brainValue = brain || brainFromEnv()
  const log = []
  const agent = { running: false, goal: null, steps: [], result: null, error: null, startedAt: null, stopped: false }
  const addLog = (s) => { log.push({ at: Date.now(), text: String(s) }); if (log.length > 500) log.splice(0, log.length - 500) }

  async function safeClient () {
    try { return await clients.get() } catch (e) { clients.lastError = e.message; return null }
  }

  async function state () {
    const api = await safeClient()
    if (!api) return { ok: false, error: clients.lastError || 'client_not_running', agent, log }
    const out = { ok: true, agent, log, brain: { configured: brainValue.configured(), model: brainValue.configured() ? brainValue.model : null } }
    for (const [k, fn] of [
      ['status', () => api.status()],
      ['observation', () => api.observe()],
      ['tasks', () => api.tasks()],
      ['game', () => api.game()],
    ]) {
      try { out[k] = await fn() } catch (e) { out[k] = { ok: false, error: e.message } }
    }
    return out
  }

  async function runAgent (goal, maxSteps = 20) {
    agent.running = true; agent.goal = goal; agent.steps = []; agent.result = null; agent.error = null; agent.startedAt = Date.now(); agent.stopped = false
    addLog(`agent start: ${goal}`)
    try {
      const api = await clients.get()
      const tools = (await api.tools()).tools
      for (let i = 0; i < maxSteps; i++) {
        if (agent.stopped) break
        const observation = await api.observe()
        const decision = await brainValue.decide({ goal, observation: observation.observation || observation, tools, history: agent.steps })
        addLog(`decision: ${JSON.stringify(decision.action)}`)
        if (decision.action.finish) {
          agent.result = { finish: true, text: decision.action.text || 'done' }
          break
        }
        if (!decision.action.tool) throw new Error('llm_missing_tool')
        const result = await api.call(decision.action.tool, decision.action.args || {})
        agent.steps.push({ at: Date.now(), action: decision.action, result })
        addLog(`tool ${decision.action.tool}: ${result.ok === false ? result.error : 'ok'}`)
        await new Promise((r) => setTimeout(r, 400))
      }
      if (!agent.result) agent.result = { finish: false, steps: agent.steps.length }
    } catch (e) {
      agent.error = e.message
      addLog(`agent error: ${e.message}`)
    } finally {
      agent.running = false
    }
  }

  async function command (text) {
    const s = String(text || '').trim()
    if (!s) return { ok: false, error: 'empty_command' }
    addLog(`> ${s}`)
    if (s.startsWith('/')) {
      const [cmd, ...rest] = s.slice(1).split(/\s+/)
      const api = await clients.get()
      if (cmd === 'help') return { ok: true, output: '/status /instances /connect <id> /observe /tools /mods /packages /install <file> /tool <name> <json> /game /launch <json> /stop /wait <sec> /agent <goal>' }
      if (cmd === 'status') return { ok: true, output: await api.status() }
      if (cmd === 'instances') return { ok: true, output: await api.instances() }
      if (cmd === 'connect') return { ok: true, output: await api.connect(rest[0] || null) }
      if (cmd === 'observe') return { ok: true, output: await api.observe() }
      if (cmd === 'tools') return { ok: true, output: await api.tools() }
      if (cmd === 'mods') return { ok: true, output: await api.mods() }
      if (cmd === 'packages') return { ok: true, output: await api.packages() }
      if (cmd === 'install') return { ok: true, output: await api.installPackage(rest.join(' ')) }
      if (cmd === 'game') return { ok: true, output: await api.game() }
      if (cmd === 'stop') return { ok: true, output: await api.stopGame() }
      if (cmd === 'wait') return { ok: true, output: await api.waitEvent({ timeoutSeconds: Number(rest[0] || 10) }) }
      if (cmd === 'launch') return { ok: true, output: await api.launchGame(JSON.parse(rest.join(' ') || '{}')) }
      if (cmd === 'tool') {
        const args = JSON.parse(rest.slice(1).join(' ') || '{}')
        return { ok: true, output: await api.call(rest[0], args) }
      }
      if (cmd === 'agent') {
        if (!brainValue.configured()) return { ok: false, error: 'llm_not_configured' }
        const goal = rest.join(' ')
        void runAgent(goal)
        return { ok: true, output: { started: true, goal } }
      }
      return { ok: false, error: `unknown_command: ${cmd}` }
    }
    if (!brainValue.configured()) {
      return { ok: false, error: 'llm_not_configured', hint: 'set ZFF_LLM_BASE / ZFF_LLM_KEY / ZFF_LLM_MODEL, or use /tool' }
    }
    void runAgent(s)
    return { ok: true, output: { started: true, goal: s } }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      if (url.pathname === '/' || url.pathname === '/index.html') {
        const html = fs.readFileSync(UI, 'utf8')
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
        return res.end(html)
      }
      if (url.pathname === '/api/state' && req.method === 'GET') return json(res, 200, await state())
      if (url.pathname === '/api/command' && req.method === 'POST') {
        const b = await body(req)
        return json(res, 200, await command(b.text))
      }
      if (url.pathname === '/api/agent/stop' && req.method === 'POST') { agent.stopped = true; return json(res, 200, { ok: true }) }
      return json(res, 404, { ok: false, error: 'not_found' })
    } catch (e) {
      return json(res, 400, { ok: false, error: e.code || 'error', message: e.message })
    }
  })
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve) })
  const addr = server.address()
  const url = `http://127.0.0.1:${addr.port}`
  const endpoint = { ok: true, pid: process.pid, port: addr.port, url, startedAt: Date.now() }
  fs.writeFileSync(path.join(home, 'debug.json'), JSON.stringify(endpoint, null, 2) + '\n')
  if (open) openBrowser(url)
  return {
    url,
    endpoint,
    server,
    state,
    async close () {
      clients.close()
      await new Promise((r) => server.close(() => r()))
      try { fs.rmSync(path.join(home, 'debug.json'), { force: true }) } catch { /* ignore */ }
    },
  }
}
