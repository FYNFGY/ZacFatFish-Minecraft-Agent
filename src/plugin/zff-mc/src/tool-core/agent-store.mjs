/**
 * AgentStore facade (MF-18): one API over the three agent-side stores.
 *
 *   cr      -> workspace/.zff/cr-store.json (agent KV; game-side memory removed)
 *   todo    -> server-side TodoList via a bridge client (optional)
 *
 * Existing tools keep their names; new code should use this facade so the namespaces cannot be
 * confused. `store_get {store:"mod"}` is intentionally not part of this facade (mod-owned, read-only).
 */
import { CrStore } from './lib/store.mjs'

export class AgentStore {
  constructor (workspace, { cr = null, todo = null } = {}) {
    this.workspace = workspace
    this.cr = cr || new CrStore(workspace)
    this.todoClient = todo
  }

  async ensure () {}

  // cr KV
  async crGet (key) { return this.cr.get(key) }
  async crSet (key, value, tags) { return this.cr.set(key, value, tags) }
  async crDelete (key) { return this.cr.delete(key) }
  async crList (prefix = '') { return this.cr.list(prefix) }

  // server TodoList (optional; unavailable without a connected bridge)
  async todoList () {
    if (!this.todoClient) return { ok: false, error: 'no_bridge', items: [] }
    return this.todoClient.rpc('zff_todo_list', {}, 5)
  }

  async todoAdd (title, spec, note, priority) {
    if (!this.todoClient) return { ok: false, error: 'no_bridge' }
    return this.todoClient.rpc('zff_todo_add', { title, spec, note, priority }, 5)
  }

  async todoUpdate (id, status, note) {
    if (!this.todoClient) return { ok: false, error: 'no_bridge' }
    return this.todoClient.rpc('zff_todo_update', { id, status, note }, 5)
  }

  async todoDone (id) {
    if (!this.todoClient) return { ok: false, error: 'no_bridge' }
    return this.todoClient.rpc('zff_todo_done', { id }, 5)
  }
}
