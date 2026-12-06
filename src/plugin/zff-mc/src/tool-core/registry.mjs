/**
 * ZFF MC / tool-core/registry.mjs —— the transport-independent tool registry.
 *
 * registerTools() (tools.mjs) populates it once. Adapters decide what to do with the entries:
 *   · 旧 adapter -> server.registerTool(name, { description, inputSchema }, handler)
 *   · zff-mc CLI         -> list / schema / call
 *   · DSH plugin         -> host tool registration (name `zff__<name>`)
 */
export function createRegistry () {
  const map = new Map()

  const reg = (name, description, schema, handler) => {
    const n = String(name || '').trim()
    if (!n) throw new Error('tool name is required')
    if (map.has(n)) throw new Error(`duplicate tool: ${n}`)
    if (typeof handler !== 'function') throw new Error(`tool ${n} has no handler`)
    map.set(n, { name: n, description: String(description || ''), schema: schema || {}, handler })
  }
  reg.has = (name) => map.has(String(name || ''))
  reg.get = (name) => map.get(String(name || '')) || null
  reg.list = () => [...map.values()]
  reg.names = () => [...map.keys()]
  reg.size = () => map.size
  return reg
}
