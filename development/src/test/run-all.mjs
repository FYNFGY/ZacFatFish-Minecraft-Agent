#!/usr/bin/env node
/**
 * Run all fast suites. Each suite is a separate process; any failure exits 1.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'

const ROOT = 'D:/mc/ZFF MC Agent Development/development/src'
const NODE = process.execPath

const SUITES = [
  { name: 'selfcheck (brakes/prompts/config/tools/CLI)', file: `${ROOT}/src/plugin/zff-mc/selfcheck.mjs` },
  { name: 'client-only combat boundary', file: `${ROOT}/test/combat-client-only.mjs` },
  { name: 'view lock removed', file: `${ROOT}/test/view-lock-removed.mjs` },
  { name: 'tool source layout (129 primitives)', file: `${ROOT}/test/tool-source-layout.mjs` },
  { name: 'skill layout (zff-client only, not deployed)', file: `${ROOT}/test/skills-layout.mjs` },
  { name: 'CLI smoke (instances/JSON/exit codes)', file: `${ROOT}/test/m0-cli-smoke.mjs` },
  { name: 'CLI command parser (tools names/force/aliases)', file: `${ROOT}/test/cli-command.mjs` },
  { name: 'CLI minimal view (player/inventory/infoTxt only)', file: `${ROOT}/test/cli-view.mjs` },
  { name: 'CLI start gate (no game action before ▶)', file: `${ROOT}/test/plugin-start-gate.mjs` },
  { name: 'tool usage (internal observation excluded)', file: `${ROOT}/test/tool-usage.mjs` },
  { name: 'inventory preflight/collect_item/InfoTxt/query_entities', file: `${ROOT}/test/m1-inventory.mjs` },
  { name: 'Xaero optional map contract', file: `${ROOT}/test/m2-xaero.mjs` },
  { name: 'Windows launcher smoke', file: `${ROOT}/test/m0-windows-smoke.mjs` },
  { name: 'plugin gate (tools endpoint/run, no daemon)', file: `${ROOT}/test/m0-plugin-gate.mjs` },
  { name: 'HTTP API (status/run/team/settings/prompts/security)', file: `${ROOT}/test/zff-api.mjs` },
  { name: 'client bundle', file: `${ROOT}/test/zff-client-bundle.mjs` },
  { name: 'settings module', file: `${ROOT}/test/zff-settings.mjs` },
  { name: 'team panel data', file: `${ROOT}/test/zff-team.mjs` },
  { name: 'interrupt engine', file: `${ROOT}/test/zff-interrupts.mjs` },
  { name: 'emergency / InfoTxt', file: `${ROOT}/test/zff-emergency.mjs` },
  { name: 'reachability library', file: `${ROOT}/test/zff-reachability.mjs` },
  { name: 'chat sanitize', file: `${ROOT}/test/zff-chat-sanitize.mjs` },
  { name: 'preset / patch YAML', file: `${ROOT}/scripts/check-zff-yaml.mjs` },
  { name: 'loop runtime (execute/observe/task/script/memory)', file: `${ROOT}/test/loop-runtime.mjs` },
  { name: 'standalone client core (discovery/lease/API/SDK)', file: `${ROOT}/test/client-core.mjs` },
  { name: 'persistent CLI (REPL/args-file/state/delta)', file: `${ROOT}/test/client-cli-repl.mjs` },
  { name: 'client args-file BOM', file: `${ROOT}/test/client-cli-bom.mjs` },
  { name: 'standalone launcher (accounts/child/one-game)', file: `${ROOT}/test/client-launcher.mjs` },
  { name: 'official auth (device-code exchange)', file: `${ROOT}/test/client-auth.mjs` },
  { name: 'debugger (UI/command/AI loop)', file: `${ROOT}/test/client-debug.mjs` },
  { name: 'client exe (main/debug same bin)', file: `${ROOT}/test/client-exe.mjs` },
  { name: 'zpck packages (manifest/version/install)', file: `${ROOT}/test/client-zpck.mjs` },
  { name: 'plugin CLI-only (cli entry/no native game tools)', file: `${ROOT}/test/plugin-client-only.mjs` },
  { name: 'plugin integrated client (cli status/get_state)', file: `${ROOT}/test/plugin-integrated-client.mjs` },
  { name: 'plugin prompt integration (cli/no stale zff__*)', file: `${ROOT}/test/plugin-prompt-integration.mjs` },
  { name: 'plugin completion mode (two prompts/閫氬叧娓告垙 auto-start)', file: `${ROOT}/test/plugin-completion-mode.mjs` },
  { name: 'bridge modVersions contract', file: `${ROOT}/test/bridge-mod-versions.mjs` },
  { name: 'release artifacts (client/plugin/bridge)', file: `${ROOT}/test/release-artifacts.mjs` },
  { name: 'docs contract', file: `${ROOT}/scripts/check-docs.mjs` },
]

const run = (file) => new Promise((resolve) => {
  const p = spawn(NODE, [file], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  let out = ''
  p.stdout.on('data', (b) => { out += b.toString() })
  p.stderr.on('data', (b) => { out += b.toString() })
  p.on('close', (code) => {
    const tail = out.trim().split(/\r?\n/).slice(-3).join(' | ')
    resolve({ code, tail })
  })
})

const results = []
for (const s of SUITES) {
  if (!existsSync(s.file)) { results.push({ ...s, ok: false, detail: 'file missing' }); continue }
  const t0 = Date.now()
  const r = await run(s.file)
  results.push({ ...s, ok: r.code === 0, ms: Date.now() - t0, detail: r.tail })
  console.log(`${r.code === 0 ? 'PASS' : 'FAIL'} ${s.name} (${Date.now() - t0} ms) ${r.tail.slice(0, 160)}`)
}

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} suites passed`)
if (failed.length) {
  console.log('failed: ' + failed.map((f) => f.name).join('; '))
  process.exit(1)
}

