/**
 * Result budget/pagination helper (MF-17).
 * Keep small results byte-for-byte unchanged; only oversized payloads get explicit truncation.
 */
export const DEFAULT_RESULT_BUDGET = 30_000

const bytesOf = (v) => Buffer.byteLength(JSON.stringify(v), 'utf8')

function truncateArrays (value, keep) {
  if (Array.isArray(value)) {
    const out = value.slice(0, keep).map((v) => truncateArrays(v, keep))
    if (value.length > keep) out.push({ truncatedItems: value.length - keep })
    return out
  }
  if (value && typeof value === 'object') {
    // Binary/binary content must not be rewritten.
    if (value.__bridgeContent) return value
    const out = {}
    for (const [k, v] of Object.entries(value)) out[k] = truncateArrays(v, keep)
    return out
  }
  if (typeof value === 'string' && value.length > 4_000) return value.slice(0, 4_000) + '…[truncated]'
  return value
}

export function budgetResult (value, maxBytes = DEFAULT_RESULT_BUDGET) {
  if (value == null || typeof value !== 'object') return value
  if (value.__bridgeContent) return value
  let bytes = 0
  try { bytes = bytesOf(value) } catch { return value }
  if (bytes <= maxBytes) return value
  let keep = 64
  let out = value
  while (keep >= 1) {
    const candidate = { ...value, truncated: true, _budget: { bytes, limit: maxBytes } }
    // Replace arrays at all levels with bounded copies.
    for (const [k, v] of Object.entries(candidate)) {
      if (Array.isArray(v)) candidate[k] = truncateArrays(v, keep)
    }
    candidate._budget.bytes = bytesOf(candidate)
    out = candidate
    if (candidate._budget.bytes <= maxBytes) break
    keep = Math.floor(keep / 2)
  }
  return out
}
