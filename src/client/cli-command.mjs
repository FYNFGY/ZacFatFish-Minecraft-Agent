/**
 * Python-like CLI command parser (also used by the plugin's CLI-only tool).
 *
 *   >>> get_state
 *   >>> collect_item minecraft:oak_log radius=8
 *   >>> mine_block x=12 y=64 z=-3
 *   >>> path_to 12 64 -3 --force
 *
 * Command names follow the tools naming scheme; `--force` maps to force:true and
 * is forwarded to the Bridge movement guard.
 */

export const TOOL_ALIASES = {
  collect_drop: 'collect_drops',
  cllect_drop: 'collect_drops',
  collect: 'collect_drops',
  state: 'get_state',
  blocks: 'block_query',
  entities: 'query_entities',
  entity: 'query_entities',
  path: 'path_to',
  walk: 'walk',
  tower: 'tower',
};

export function canonicalTool (name) {
  const raw = String(name || '').trim().toLowerCase()
  return TOOL_ALIASES[raw] || raw
}

function scalar (raw) {
  const s = String(raw ?? '')
  if (s === 'true') return true
  if (s === 'false') return false
  if (s === 'null') return null
  if (/^-?\d+$/.test(s)) return Number(s)
  if (/^-?\d+\.\d+$/.test(s)) return Number(s)
  if ((s.startsWith('{') && s.endsWith('}')) || (s.startsWith('[') && s.endsWith(']'))) {
    try { return JSON.parse(s) } catch { return s }
  }
  return s
}

function number (v) {
  const n = Number(v)
  return Number.isFinite(n) ? n : v
}

/** Apply positional arguments for the common movement/tool shapes. */
function mapPositionals (tool, pos) {
  const out = {}
  if (!pos.length) return out
  const set = (k, v) => { if (out[k] === undefined) out[k] = v }
  if (tool === 'collect_item') set('item_id', pos[0])
  else if (tool === 'collect_drops') set('radius', number(pos[0]))
  else if (tool === 'mine_block') {
    if (pos.length >= 3) { set('x', number(pos[0])); set('y', number(pos[1])); set('z', number(pos[2])); if (pos[3]) set('count', number(pos[3])) }
  } else if (tool === 'path_to' || tool === 'path_open' || tool === 'path_open_ex' || tool === 'dig_tunnel') {
    if (pos.length >= 3) { set('x', number(pos[0])); set('y', number(pos[1])); set('z', number(pos[2])); if (pos[3]) set('range', number(pos[3])) }
  } else if (tool === 'walk_to') {
    if (pos.length >= 2) { set('x', number(pos[0])); set('z', number(pos[1])); if (pos[2]) set('range', number(pos[2])) }
  } else if (tool === 'tower') {
    set('blocks', number(pos[0])); if (pos[1]) set('item', pos[1])
  } else if (tool === 'craft') {
    set('item', pos[0]); if (pos[1]) set('count', number(pos[1]))
  } else if (tool === 'block_query' || tool === 'collision_query') {
    if (pos.length >= 3) { set('x', number(pos[0])); set('y', number(pos[1])); set('z', number(pos[2])) }
  } else if (tool === 'chat' || tool === 'chat_turn') {
    set('message', pos.join(' '))
  } else if (tool === 'query_entities' || tool === 'entity_query') {
    set('radius', number(pos[0]))
  } else if (tool === 'wait_events' || tool === 'wait_event') {
    set('timeoutSeconds', number(pos[0]))
  } else {
    // Unknown shape: give a useful error rather than silently dropping the args.
    throw new Error(`unknown_positional_for_${tool}; use key=value or --args JSON`)
  }
  return out
}

/**
 * @param {string[]} tokens command tokens **including** the tool name
 * @param {object} base extra args (e.g. from --args-file)
 */
export function parseToolInvocation (tokens, base = {}) {
  const list = Array.isArray(tokens) ? tokens.slice() : []
  if (!list.length) throw new Error('missing tool name')
  const tool = canonicalTool(list.shift())
  const out = { ...(base && typeof base === 'object' ? base : {}) }
  const positional = []
  for (let i = 0; i < list.length; i++) {
    const tok = list[i]
    if (tok === '--args') {
      const raw = list[++i]
      if (raw === undefined) throw new Error('--args needs JSON')
      const parsed = scalar(raw)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('--args must be a JSON object')
      Object.assign(out, parsed)
      continue
    }
    if (tok === '--args-file') { i++; continue }
    if (tok === '--force') { out.force = true; continue }
    if (tok === '--no-force') { out.force = false; continue }
    if (tok === '--timeout') { i++; continue } // no tool-call timeout; poll query_job_status instead
    if (tok.startsWith('--') && tok.includes('=')) {
      const eq = tok.indexOf('=')
      out[tok.slice(2, eq)] = scalar(tok.slice(eq + 1))
      continue
    }
    if (tok.startsWith('--')) {
      const key = tok.slice(2)
      const next = list[++i]
      if (next === undefined || next.startsWith('--')) { out[key] = true; if (next !== undefined) i--; continue }
      out[key] = scalar(next)
      continue
    }
    if (tok.includes('=')) {
      const eq = tok.indexOf('=')
      out[tok.slice(0, eq)] = scalar(tok.slice(eq + 1))
      continue
    }
    positional.push(scalar(tok))
  }
  Object.assign(out, mapPositionals(tool, positional))
  return { tool, args: out }
}
