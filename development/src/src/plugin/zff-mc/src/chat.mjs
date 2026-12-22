/** ZFF MC chat helpers: normalize chat_history and detect pause votes. */

/** Admin verification window: spoke in the last 60 s. */
export const ADMIN_WINDOW_MS = 60_000

/** Default pause regex. */
export const DEFAULT_PAUSE_REGEX = '停|别动|别干|别做|休息|下班|挂机|不用你'

const num = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** Normalize the various chat_history shapes into [{time,type,sender,text,outgoing}]. */
export function normalizeChatMessages (payload) {
  const list = Array.isArray(payload)
    ? payload
    : (Array.isArray(payload?.messages) ? payload.messages
      : (Array.isArray(payload?.data?.messages) ? payload.data.messages
        : (Array.isArray(payload?.json?.messages) ? payload.json.messages : [])))
  const out = []
  for (const m of list) {
    if (!m || typeof m !== 'object') continue
    out.push({
      time: num(m.time) ?? num(m.ts) ?? num(m.at) ?? 0,
      type: String(m.type ?? 'chat'),
      sender: m.sender !== undefined && m.sender !== null ? String(m.sender) : (m.who !== undefined ? String(m.who) : null),
      text: String(m.text ?? m.message ?? ''),
      outgoing: m.outgoing === true || m.self === true,
    })
  }
  return out
}

/** Keep only player chat (not outgoing) in the recent window. */
export function recentPlayerChats ({ messages, now = Date.now(), windowMs = ADMIN_WINDOW_MS }) {
  const from = now - Math.max(0, Number(windowMs) || 0)
  return (Array.isArray(messages) ? messages : [])
    .filter((m) => m && m.type === 'chat' && m.outgoing !== true)
    .filter((m) => !m.time || m.time >= from)
    .sort((a, b) => (a.time ?? 0) - (b.time ?? 0))
}

/** Did an admin speak in the recent window? */
export function findAdminSender ({ messages, admins, now = Date.now(), windowMs = ADMIN_WINDOW_MS }) {
  const adminSet = new Set((Array.isArray(admins) ? admins : []).map((a) => String(a ?? '').trim().toLowerCase()).filter(Boolean))
  const recent = recentPlayerChats({ messages, now, windowMs })
  if (!adminSet.size) return { found: false, sender: null, at: null, text: null, checked: recent.length }
  for (let i = recent.length - 1; i >= 0; i--) {
    const m = recent[i]
    const who = String(m.sender ?? '').trim().toLowerCase()
    if (who && adminSet.has(who)) return { found: true, sender: m.sender, at: m.time || null, text: m.text, checked: recent.length }
  }
  return { found: false, sender: null, at: null, text: null, checked: recent.length }
}

/** Detect pause/resume from the newest player message. */
export function detectPauseVote ({ messages, now = Date.now(), windowMs = ADMIN_WINDOW_MS, pauseRegex = DEFAULT_PAUSE_REGEX, pausedAt = null }) {
  const recent = recentPlayerChats({ messages, now, windowMs })
  if (!recent.length) return { action: 'none', at: null, text: null, sender: null }
  let re = null
  try { re = new RegExp(pauseRegex) } catch { re = null }
  if (!re) return { action: 'none', at: null, text: null, sender: null, reason: 'bad_regex' }
  const last = recent[recent.length - 1]
  if (re.test(String(last.text ?? ''))) {
    return { action: 'pause', at: last.time || now, text: last.text, sender: last.sender }
  }
  if (pausedAt !== null && pausedAt !== undefined) {
    const newer = recent.find((m) => (m.time || 0) > Number(pausedAt))
    if (newer) return { action: 'resume', at: newer.time || now, text: newer.text, sender: newer.sender }
  }
  return { action: 'none', at: null, text: null, sender: recent[recent.length - 1]?.sender ?? null }
}
