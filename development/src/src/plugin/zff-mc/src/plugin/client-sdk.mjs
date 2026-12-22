/**
 * Resolve the standalone client SDK in both the source tree and the flattened
 * plugin release. The plugin only uses this as a thin proxy.
 */
const candidates = [
  '../../../../client/sdk.mjs', // source: src/plugin/zff-mc/src/plugin
  '../client/sdk.mjs',         // release: src/plugin
  '../../../client/sdk.mjs',
]
let mod = null
for (const rel of candidates) {
  try { mod = await import(new URL(rel, import.meta.url)); break } catch { /* next */ }
}
if (!mod) throw new Error('standalone client SDK not found')
export const ClientApi = mod.ClientApi
export const ClientError = mod.ClientError
export const discover = mod.discover
