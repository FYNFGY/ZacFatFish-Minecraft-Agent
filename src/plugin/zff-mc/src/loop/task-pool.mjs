/**
 * ZFF MC / src/loop/task-pool.mjs
 *
 * Every public tool call becomes a task object. Action jobs already return a
 * Bridge jobId; this pool adds a controller-level taskId so the agent can
 * list/cancel/suspend/resume work without knowing transport details.
 */
import { randomUUID } from 'node:crypto'

const TERMINAL = new Set(['done', 'failed', 'cancelled'])
const MAX_TASKS = 300

export class TaskPool {
  constructor ({ onCancelJob = null, now = () => Date.now() } = {}) {
    this.onCancelJob = onCancelJob
    this.now = now
    this.tasks = new Map()
  }

  submit ({ tool, args = {}, group = null, run }) {
    if (typeof run !== 'function') throw new Error('TaskPool.submit needs run()')
    this.prune()
    const id = `t-${randomUUID().slice(0, 8)}`
    const task = {
      id,
      tool,
      args,
      group,
      state: 'running',
      createdAt: this.now(),
      startedAt: this.now(),
      finishedAt: null,
      result: undefined,
      error: null,
      jobId: null,
      suspended: false,
      cancelled: false,
    }
    this.tasks.set(id, task)
    task.promise = Promise.resolve()
      .then(() => run(task))
      .then((value) => {
        if (task.state === 'cancelled') {
          const v = value && typeof value === 'object' ? (value.value || value) : null
          if (v && typeof v === 'object' && v.jobId && typeof this.onCancelJob === 'function') {
            void Promise.resolve(this.onCancelJob(String(v.jobId))).catch(() => {})
          }
          return value
        }
        task.state = 'done'
        task.result = value
        task.finishedAt = this.now()
        const v = value && typeof value === 'object' ? (value.value || value) : null
        if (v && typeof v === 'object' && v.jobId) task.jobId = String(v.jobId)
        return value
      })
      .catch((e) => {
        task.state = 'failed'
        task.error = { code: e?.code || 'task_failed', message: e?.message || String(e) }
        task.finishedAt = this.now()
        return undefined
      })
    return task
  }

  get (id) {
    return this.tasks.get(String(id || '')) || null
  }

  list () {
    return [...this.tasks.values()].sort((a, b) => b.createdAt - a.createdAt)
  }

  status (id) {
    const t = this.get(id)
    if (!t) return null
    return {
      taskId: t.id,
      tool: t.tool,
      state: t.state,
      group: t.group,
      jobId: t.jobId,
      suspended: t.suspended,
      createdAt: t.createdAt,
      finishedAt: t.finishedAt,
      result: t.result,
      error: t.error,
    }
  }

  async cancel (id) {
    const t = this.get(id)
    if (!t) return { ok: false, error: 'unknown_task', taskId: id }
    if (TERMINAL.has(t.state)) return { ok: true, taskId: id, state: t.state, cancelled: false }
    t.cancelled = true
    t.state = 'cancelled'
    t.finishedAt = this.now()
    let jobCancel = null
    if (t.jobId && typeof this.onCancelJob === 'function') {
      try { jobCancel = await this.onCancelJob(t.jobId) } catch (e) { jobCancel = { ok: false, error: e?.message || String(e) } }
    }
    return { ok: true, taskId: id, state: 'cancelled', jobCancel }
  }

  suspend (id) {
    const t = this.get(id)
    if (!t) return { ok: false, error: 'unknown_task', taskId: id }
    if (TERMINAL.has(t.state)) return { ok: false, error: 'task_terminal', taskId: id, state: t.state }
    t.suspended = true
    return { ok: true, taskId: id, state: t.state, suspended: true, note: 'cooperative; bridge jobs cannot be paused mid-tick' }
  }

  resume (id) {
    const t = this.get(id)
    if (!t) return { ok: false, error: 'unknown_task', taskId: id }
    t.suspended = false
    return { ok: true, taskId: id, state: t.state, suspended: false }
  }

  prune () {
    if (this.tasks.size < MAX_TASKS) return
    for (const t of this.list().reverse()) {
      if (TERMINAL.has(t.state)) this.tasks.delete(t.id)
      if (this.tasks.size < MAX_TASKS) return
    }
  }
}
