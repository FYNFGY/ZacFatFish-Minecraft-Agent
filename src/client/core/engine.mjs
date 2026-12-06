/**
 * Resolve the shared engine in source and packaged layouts.
 * Source: src/client/core -> ../../plugin/zff-mc/src
 * Packaged client: client/core -> ../vendor/zff-mc/src
 */
const bases = [
  new URL('../../plugin/zff-mc/src/', import.meta.url),
  new URL('../vendor/zff-mc/src/', import.meta.url),
  new URL('./vendor/zff-mc/src/', import.meta.url),
]

let mods = null
for (const base of bases) {
  try {
    const runtime = await import(new URL('tool-core/runtime.mjs', base).href)
    const loop = await import(new URL('loop/loop-runtime.mjs', base).href)
    const roots = await import(new URL('root-tools/index.mjs', base).href)
    const bridge = await import(new URL('tool-core/bridge-client.mjs', base).href)
    mods = { createToolRuntime: runtime.createToolRuntime, LoopRuntime: loop.LoopRuntime, ROOT_TOOL_NAMES: roots.ROOT_TOOL_NAMES, BridgeClient: bridge.BridgeClient, selectInstance: bridge.selectInstance }
    break
  } catch { /* next */ }
}
if (!mods) throw new Error('shared ZFF engine not found')
export const { createToolRuntime, LoopRuntime, ROOT_TOOL_NAMES, BridgeClient, selectInstance } = mods
