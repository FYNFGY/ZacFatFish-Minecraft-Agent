/**
 * Small SDK for other agents. Discovers a running standalone client via
 * <ZFF_CLIENT_HOME>/client.json, then talks to its localhost HTTP API.
 */
import fs from 'node:fs'
import path from 'node:path'
import { clientHome } from './core/paths.mjs'

export class ClientError extends Error {
  constructor (code, message, status = 0, body = null) {
    super(message || code)
    this.name = 'ClientError'
    this.code = code
    this.status = status
    this.body = body
  }
}

export function discover ({ home = clientHome() } = {}) {
  const file = path.join(home, 'client.json')
  let data
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')) } catch {
    throw new ClientError('client_not_running', `no client endpoint at ${file}`)
  }
  if (!data?.port || !data?.token) throw new ClientError('bad_endpoint', `invalid ${file}`)
  return { ...data, url: `http://127.0.0.1:${data.port}`, home }
}

export class ClientApi {
  constructor ({ home = clientHome(), endpoint = null } = {}) {
    this.endpoint = endpoint || discover({ home })
  }

  async request (method, pathname, body = null) {
    const res = await fetch(this.endpoint.url + pathname, {
      method,
      headers: {
        authorization: `Bearer ${this.endpoint.token}`,
        ...(body == null ? {} : { 'content-type': 'application/json' }),
      },
      body: body == null ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    let json = null
    try { json = text ? JSON.parse(text) : null } catch { /* text */ }
    if (!res.ok || json?.ok === false) {
      throw new ClientError(json?.error || `http_${res.status}`, json?.message || text, res.status, json)
    }
    return json
  }

  status () { return this.request('GET', '/v1/status') }
  instances (all = false) { return this.request('GET', `/v1/instances${all ? '?all=1' : ''}`) }
  connect (selector = null) { return this.request('POST', '/v1/connect', { instanceId: selector }) }
  disconnect () { return this.request('POST', '/v1/disconnect') }
  tools () { return this.request('GET', '/v1/tools') }
  call (name, args = {}) { return this.request('POST', `/v1/tools/${encodeURIComponent(name)}`, { args }) }
  observe () { return this.request('GET', '/v1/observe') }
  game () { return this.request('GET', '/v1/game') }
  mods () { return this.request('GET', '/v1/mods') }
  packages () { return this.request('GET', '/v1/packages') }
  installPackage (path) { return this.request('POST', '/v1/packages/install', { path }) }
  removePackage (id, version = null) { return this.request('POST', '/v1/packages/remove', { id, version }) }
  launchGame (opts = {}) { return this.request('POST', '/v1/game/launch', opts) }
  stopGame () { return this.request('POST', '/v1/game/stop') }
  tasks () { return this.request('GET', '/v1/tasks') }
  task (id) { return this.request('GET', `/v1/tasks/${encodeURIComponent(id)}`) }
  cancel (id) { return this.request('POST', `/v1/tasks/${encodeURIComponent(id)}/cancel`) }
  waitEvent (args = {}) { return this.request('POST', '/v1/wait_event', args) }
  script (source, timeoutMs = null) { return this.request('POST', '/v1/script', { script: source, timeoutMs }) }
  shutdown () { return this.request('POST', '/v1/shutdown') }
}

export function connectClient (opts) {
  return new ClientApi(opts)
}
