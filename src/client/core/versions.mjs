/** Small version/range matcher for zpck requirements. */
export function parseVersion (v) {
  return String(v || '').trim().replace(/^v/i, '').split(/[.+-]/).slice(0, 3).map((x) => {
    const n = parseInt(x, 10)
    return Number.isFinite(n) ? n : 0
  })
}

export function compareVersion (a, b) {
  const av = parseVersion(a)
  const bv = parseVersion(b)
  for (let i = 0; i < 3; i++) {
    const d = (av[i] || 0) - (bv[i] || 0)
    if (d !== 0) return d < 0 ? -1 : 1
  }
  return 0
}

function cmp (version, op, target) {
  const c = compareVersion(version, target)
  if (op === '>=') return c >= 0
  if (op === '<=') return c <= 0
  if (op === '>') return c > 0
  if (op === '<') return c < 0
  if (op === '=' || op === '==') return c === 0
  return false
}

export function satisfies (version, range) {
  const r = String(range ?? '*').trim()
  if (!version) return false
  if (!r || r === '*') return true
  if (r.startsWith('^')) {
    const base = parseVersion(r.slice(1))
    const c = compareVersion(version, r.slice(1))
    if (c < 0) return false
    return base[0] > 0 ? compareVersion(version, `${base[0] + 1}.0.0`) < 0 : true
  }
  if (r.startsWith('~')) {
    const base = parseVersion(r.slice(1))
    const c = compareVersion(version, r.slice(1))
    if (c < 0) return false
    return compareVersion(version, `${base[0]}.${base[1] + 1}.0`) < 0
  }
  const parts = r.split(/\s+/).filter(Boolean)
  for (const p of parts) {
    const m = p.match(/^(>=|<=|>|<|==|=)?(.+)$/)
    if (!m) return false
    const op = m[1] || '='
    const target = m[2]
    if (target.includes('x') || target.includes('*')) {
      const base = parseVersion(target)
      if (parseVersion(version)[0] !== base[0]) return false
      if (target.split('.')[1] && !target.split('.')[1].includes('x') && !target.split('.')[1].includes('*') && parseVersion(version)[1] !== base[1]) return false
      continue
    }
    if (!cmp(version, op, target)) return false
  }
  return true
}

export function requirementsMatch (requires, mods = {}) {
  if (!requires) return true
  const all = Array.isArray(requires) ? requires : [requires]
  for (const req of all) {
    const id = req.modId || req.id
    if (!id || id === 'minecraft') continue
    const version = mods[id]
    if (!version) return false
    if (req.version && !satisfies(version, req.version)) return false
    if (req.versions && !req.versions.some((r) => satisfies(version, r))) return false
  }
  return true
}
