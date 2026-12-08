/**
 * Local HTTP API for the standalone client. Other agents can use this instead of
 * embedding DSH. Every /v1 call requires the bearer token written to client.json.
 */
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

import { readOrCreateToken } from './paths.mjs'

function json (res, code, body) {
  const text = JSON.stringify(body)
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  })
  res.end(text)
}

function readBody (req) {
  return new Promise((resolve, reject) => {
    let n = 0
    const chunks = []
    req.on('data', (c) => {
      n += c.length
      if (n > 2 * 1024 * 1024) { reject(new Error('body_too_large')); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      if (!text.trim()) return resolve({})
      try { resolve(JSON.parse(text)) } catch { reject(new Error('bad_json')) }
    })
    req.on('error', reject)
  })
}

function auth (req, token) {
  const h = String(req.headers.authorization || '')
  return h === `Bearer ${token}`
}

function selectorFrom (body) {
  return body?.instanceId ?? body?.instance ?? body?.selector ?? null
}

export async function startServer ({ client, home, port = 0, token = null, onShutdown = null } = {}) {
  await client.init()
  const tokenValue = token || readOrCreateToken(path.join(home, 'api-token'))
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const p = url.pathname.replace(/\/+$/, '') || '/'
      if (p === '/health') return json(res, 200, { ok: true, pid: process.pid, version: '0.1.0' })
      if (!auth(req, tokenValue)) return json(res, 401, { ok: false, error: 'unauthorized' })

      if (req.method === 'GET' && p === '/v1/status') return json(res, 200, await client.statusLive())
      if (req.method === 'GET' && p === '/v1/game') return json(res, 200, client.gameStatus())
      if (req.method === 'GET' && p === '/v1/mods') return json(res, 200, client.modInfo())
      if (req.method === 'GET' && p === '/v1/packages') return json(res, 200, client.modInfo().packages)
      if (req.method === 'POST' && p === '/v1/packages/install') {
        const b = await readBody(req)
        return json(res, 200, await client.installPackage(b.path, { force: b.force === true }))
      }
      if (req.method === 'POST' && p === '/v1/packages/remove') {
        const b = await readBody(req)
        return json(res, 200, client.removePackage(b.id, b.version || null))
      }
      if (req.method === 'POST' && p === '/v1/game/stop') return json(res, 200, await client.stopGame())
      if (req.method === 'POST' && p === '/v1/game/launch') {
        const body = await readBody(req)
        return json(res, 200, { ok: true, ...(await client.launchGame(body || {})) })
      }
      if (req.method === 'GET' && p === '/v1/instances') {
        return json(res, 200, { ok: true, instances: await client.listInstances({ includeExpired: url.searchParams.get('all') === '1' }) })
      }
      if (req.method === 'POST' && p === '/v1/connect') {
        const body = await readBody(req)
        return json(res, 200, { ok: true, ...(await client.connect(selectorFrom(body))) })
      }
      if (req.method === 'POST' && p === '/v1/disconnect') return json(res, 200, await client.disconnect())
      if (req.method === 'GET' && p === '/v1/tools') return json(res, 200, { ok: true, tools: client.listTools() })
      if (req.method === 'GET' && p === '/v1/observe') return json(res, 200, await client.observe())
      if (req.method === 'GET' && p === '/v1/tasks') return json(res, 200, await client.taskList())
      if (req.method === 'POST' && p === '/v1/wait_event') {
        const body = await readBody(req)
        return json(res, 200, await client.waitEvent(body || {}))
      }
      if (req.method === 'POST' && p === '/v1/script') {
        const body = await readBody(req)
        return json(res, 200, await client.runScript(body?.script || '', { timeoutMs: body?.timeoutMs }))
      }
      const toolMatch = p.match(/^\/v1\/tools\/([^/]+)$/)
      if (req.method === 'POST' && toolMatch) {
        const body = await readBody(req)
        const args = body?.args && typeof body.args === 'object' ? body.args : body
        return json(res, 200, await client.call(decodeURIComponent(toolMatch[1]), args, { taskId: body?.taskId || null }))
      }
      const taskMatch = p.match(/^\/v1\/tasks\/([^/]+)$/)
      if (req.method === 'GET' && taskMatch) return json(res, 200, await client.task(decodeURIComponent(taskMatch[1])))
      const cancelMatch = p.match(/^\/v1\/tasks\/([^/]+)\/cancel$/)
      if (req.method === 'POST' && cancelMatch) return json(res, 200, await client.cancelTask(decodeURIComponent(cancelMatch[1])))
      if (req.method === 'POST' && p === '/v1/shutdown') {
        json(res, 200, { ok: true, action: 'shutdown' })
        setImmediate(() => { try { onShutdown?.() } catch { /* ignore */ } })
        return
      }
      return json(res, 404, { ok: false, error: 'not_found' })
    } catch (e) {
      const code = e?.code === 'not_connected' || e?.code === 'instance_occupied' ? 409 : 400
      return json(res, code, { ok: false, error: e?.code || 'error', message: e?.message || String(e) })
    }
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  const addr = server.address()
  const endpoint = {
    ok: true,
    pid: process.pid,
    port: addr.port,
    token: tokenValue,
    version: '0.1.0',
    startedAt: Date.now(),
  }
  const file = path.join(home, 'client.json')
  fs.writeFileSync(file, JSON.stringify(endpoint, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
  return {
    server,
    endpoint: { ...endpoint, url: `http://127.0.0.1:${addr.port}` },
    file,
    async close () {
      await new Promise((resolve) => server.close(() => resolve()))
      try {
        const cur = JSON.parse(fs.readFileSync(file, 'utf8'))
        if (Number(cur.pid) === process.pid) fs.rmSync(file, { force: true })
      } catch { /* ignore */ }
    },
  }
}
