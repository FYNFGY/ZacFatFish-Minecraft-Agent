/**
 * Version handshake shared by CLI and plugin.
 * Bridge protocol is intentionally small: accept 0.2.x; a different major/minor fails loudly.
 */
export const BRIDGE_VERSION_REQUIRED = '0.2.x'
export const CLI_VERSION = '0.1.0'
export const RUNTIME_VERSION = '0.2.0-m2'

export function bridgeCompatible (version) {
  if (version == null || version === '') return { ok: false, error: 'version_missing', message: 'Bridge did not report bridgeVersion' }
  const s = String(version).trim()
  const m = s.match(/^(\d+)\.(\d+)(?:\.|$)/)
  if (!m) return { ok: false, error: 'version_bad', message: `Unparseable bridgeVersion: ${s}` }
  const major = Number(m[1])
  const minor = Number(m[2])
  if (major !== 0 || minor !== 2) {
    return {
      ok: false,
      error: 'version_mismatch',
      message: `Bridge ${s} is incompatible with ${BRIDGE_VERSION_REQUIRED} (expected 0.2.x)`,
      bridge: s,
    }
  }
  return { ok: true, bridge: s, required: BRIDGE_VERSION_REQUIRED }
}

export function versionCheck ({ bridgeVersion, runtimeVersion = RUNTIME_VERSION } = {}) {
  const b = bridgeCompatible(bridgeVersion)
  return {
    ok: b.ok,
    cli: CLI_VERSION,
    runtime: runtimeVersion,
    bridge: bridgeVersion ?? null,
    required: BRIDGE_VERSION_REQUIRED,
    ...(b.ok ? {} : { error: b.error, message: b.message }),
  }
}
