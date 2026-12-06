/** Shared contract constants (MF-10): one vocabulary for errors, job states and list envelopes. */
export const ERROR_CODES = Object.freeze([
  'not_loaded', 'not_found', 'not_connected', 'disconnected', 'no_permission',
  'blocked', 'no_progress', 'timeout', 'unsupported', 'invalid_args', 'version_mismatch',
  'inventory_full', 'item_not_found_in_range', 'interrupted', 'internal',
])

export const JOB_STATES = Object.freeze(['queued', 'running', 'done', 'failed', 'cancelled', 'timeout', 'unknown'])
export const TERMINAL_JOB_STATES = Object.freeze(['done', 'failed', 'cancelled'])

export function normalizeError (e) {
  if (!e) return { ok: false, error: 'internal', message: 'unknown error' }
  const code = String(e.code || e.error || 'internal')
  return {
    ok: false,
    error: ERROR_CODES.includes(code) ? code : 'internal',
    message: String(e.message || e),
    ...(e.reason ? { reason: e.reason } : {}),
  }
}

export function listEnvelope (items, total = null, truncated = false) {
  const arr = Array.isArray(items) ? items : []
  return { items: arr, total: total == null ? arr.length : total, truncated: !!truncated }
}

export function isTerminalJob (state) {
  return TERMINAL_JOB_STATES.includes(String(state || '').toLowerCase())
}

export function assertEnvelope (value) {
  if (!value || typeof value !== 'object') throw new Error('envelope must be an object')
  if (typeof value.ok !== 'boolean') throw new Error('envelope.ok must be boolean')
  if (value.ok === false && !ERROR_CODES.includes(String(value.error))) throw new Error(`unknown error code: ${value.error}`)
  return true
}
