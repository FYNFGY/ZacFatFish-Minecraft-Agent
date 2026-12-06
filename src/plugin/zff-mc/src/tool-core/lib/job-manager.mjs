/**
 * JobManager (MF-19): one place for job lifecycle semantics.
 * It is transport-independent: pass a BridgeClient-like object with job()/cancel()/jobs().
 */
export const TERMINAL = new Set(['done', 'failed', 'cancelled'])

export class JobManager {
  constructor (store, { pollMs = 250, timeoutMs = 60_000 } = {}) {
    this.store = store
    this.pollMs = pollMs
    this.timeoutMs = timeoutMs
  }

  async status (jobId) {
    const j = await this.store.job(jobId)
    return normalizeJob(j, jobId)
  }

  async cancel (jobId) {
    try {
      const r = await this.store.cancel(jobId)
      return { ok: true, cancelled: true, result: r }
    } catch (e) {
      return { ok: false, cancelled: false, error: e?.code || 'cancel_failed', message: String(e?.message || e) }
    }
  }

  async list () {
    if (typeof this.store.jobs !== 'function') return { ok: false, error: 'unsupported', jobs: [] }
    const r = await this.store.jobs()
    return { ok: true, jobs: Array.isArray(r?.jobs) ? r.jobs.map((j) => normalizeJob(j, j?.jobId)) : [] }
  }

  /** Poll until terminal. Returns the last normalized status (or timeout). */
  async wait (jobId, { timeoutMs = this.timeoutMs, pollMs = this.pollMs, onTick = null } = {}) {
    const deadline = Date.now() + Math.max(0, Number(timeoutMs) || 0)
    let last = null
    while (Date.now() <= deadline) {
      last = await this.status(jobId)
      if (onTick) {
        try { const stop = await onTick(last); if (stop) return last } catch { /* caller hook is best effort */ }
      }
      if (TERMINAL.has(last.state)) return last
      if (last.state === 'unknown' && last.error === 'not_found') return last
      await new Promise((r) => setTimeout(r, pollMs))
    }
    return { ...(last || { jobId }), state: 'timeout', timeout: true }
  }
}

export function normalizeJob (j, fallbackId = null) {
  if (!j || typeof j !== 'object') return { jobId: fallbackId, state: 'unknown' }
  const state = String(j.state || j.status || 'unknown').toLowerCase()
  return {
    jobId: j.jobId ?? fallbackId,
    tool: j.tool ?? null,
    state,
    progress: j.progress ?? null,
    metrics: j.metrics ?? null,
    result: j.result ?? null,
    error: j.error ?? null,
    reason: j.reason ?? null,
    startedAt: j.startedAt ?? null,
    finishedAt: j.finishedAt ?? null,
  }
}
