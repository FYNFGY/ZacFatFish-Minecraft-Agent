/**
 * M0 parity harness hook: make external HTTP deterministic and offline.
 *
 * The bridge lives on 127.0.0.1 and is passed through untouched. Anything else (GitHub
 * blueprint search, etc.) returns an empty JSON payload so both transports see the same
 * answer regardless of network/proxy state.
 */
const realFetch = globalThis.fetch.bind(globalThis)

globalThis.fetch = async function patchedFetch (input, init) {
  const raw = typeof input === 'string' ? input : (input && input.url) || String(input)
  let host = ''
  try { host = new URL(raw).hostname } catch { /* not a URL */ }
  if (host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '') {
    return realFetch(input, init)
  }
  const body = JSON.stringify({ items: [], total_count: 0, tree: [], message: 'offline parity stub' })
  return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })
}
