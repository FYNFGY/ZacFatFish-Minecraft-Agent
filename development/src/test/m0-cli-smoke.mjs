#!/usr/bin/env node
/**
 * M0-02/03/07 — CLI smoke: commands, instance discovery, JSON purity, exit codes.
 *
 *   node test/m0-cli-smoke.mjs
 *
 * Uses the deterministic fake bridge (no Minecraft client). Evidence is written to
 * evidence/m0/cli-smoke.json.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startFakeBridge, writeInstance } from './fake-bridge.mjs'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const CLI = 'D:\\mc\\ZFF MC Agent Development\\development\\src\\src\\plugin\\zff-mc\\src\\cli.mjs'
const EVIDENCE = path.join(ROOT, 'evidence', 'm0')
const NODE = process.execPath

let pass = 0
let fail = 0
const results = []
const ok = (name, cond, detail) => {
  if (cond) { pass++; results.push({ name, ok: true }) } else { fail++; results.push({ name, ok: false, detail }); console.log(`  FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`) }
}

function runCli (args, { stateDir, workspace, env = {}, timeoutMs = 20000, shell = false } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now()
    const p = spawn(NODE, [CLI, ...args, '--state-dir', stateDir, '--workspace', workspace], {
      windowsHide: true,
      shell,
      env: { ...process.env, MC_STATE_DIR: stateDir, ...env },
    })
    let stdout = ''
    let stderr = ''
    p.stdout.on('data', (b) => { stdout += b.toString('utf8') })
    p.stderr.on('data', (b) => { stderr += b.toString('utf8') })
    const timer = setTimeout(() => { try { p.kill() } catch { /* ignore */ } }, timeoutMs)
    p.on('close', (code) => {
      clearTimeout(timer)
      let json = null
      let parseError = null
      const lines = stdout.trim().split(/\r?\n/).filter(Boolean)
      try { json = lines.length ? JSON.parse(lines[lines.length - 1]) : null } catch (e) { parseError = e.message }
      resolve({ code, stdout, stderr, json, parseError, lines: lines.length, ms: Date.now() - t0 })
    })
  })
}

async function main () {
  fs.mkdirSync(EVIDENCE, { recursive: true })
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-cli-'))
  const gameA = path.join(root, 'game-a')
  const gameB = path.join(root, 'game-b')
  const stateA = path.join(root, 'state-main')
  const stateB = path.join(root, 'state-b')
  const stateEmpty = path.join(root, 'state-empty')
  const ws = path.join(root, 'workspace')
  for (const d of [gameA, gameB, stateA, stateB, stateEmpty, ws]) fs.mkdirSync(d, { recursive: true })

  const bridgeA = await startFakeBridge({ gameDir: gameA, token: 'cli-a-token' })
  const bridgeB = await startFakeBridge({ gameDir: gameB, token: 'cli-b-token' })
  writeInstance({ stateDir: stateA, port: bridgeA.port, token: bridgeA.token, gameDir: gameA, name: 'inst' })
  // Second client in another state dir (for multi-client tests).
  writeInstance({ stateDir: stateB, port: bridgeB.port, token: bridgeB.token, gameDir: gameB, name: 'inst' })
  const heartbeat = setInterval(() => {
    writeInstance({ stateDir: stateA, port: bridgeA.port, token: bridgeA.token, gameDir: gameA, name: 'inst' })
    writeInstance({ stateDir: stateB, port: bridgeB.port, token: bridgeB.token, gameDir: gameB, name: 'inst' })
  }, 3000)
  heartbeat.unref?.()

  try {
    // version
    const version = await runCli(['version', '--json'], { stateDir: stateA, workspace: ws })
    ok('version exit 0', version.code === 0, version.code)
    ok('version pure JSON', version.json && version.json.ok === true && version.lines === 1, { parseError: version.parseError, lines: version.lines })
    ok('version tools=129', version.json?.tools === 129, version.json?.tools)
    ok('version manual exists', typeof version.json?.manual?.path === 'string' && fs.existsSync(version.json.manual.path), version.json?.manual)

    // tool list
    const list = await runCli(['tool', 'list', '--json'], { stateDir: stateA, workspace: ws })
    ok('tool list exit 0', list.code === 0, list.code)
    ok('tool list count=129', list.json?.count === 129, list.json?.count)
    ok('tool list contains get_state', list.json?.tools?.some((t) => t.name === 'get_state'), list.json?.tools?.slice(0, 3))

    // schema
    const schema = await runCli(['tool', 'schema', 'path_to', '--json'], { stateDir: stateA, workspace: ws })
    ok('tool schema exit 0', schema.code === 0, schema.code)
    ok('tool schema required x/y/z', JSON.stringify(schema.json?.schema?.required) === JSON.stringify(['x', 'y', 'z']), schema.json?.schema?.required)

    // clients (one live)
    const clients = await runCli(['clients', '--json'], { stateDir: stateA, workspace: ws })
    ok('clients exit 0', clients.code === 0, clients.code)
    ok('clients count=1', clients.json?.count === 1, clients.json?.count)
    ok('clients username filled', clients.json?.clients?.[0]?.username === 'ParityBot', clients.json?.clients?.[0])
    ok('clients token never printed', !clients.stdout.includes(bridgeA.token) && !clients.stderr.includes(bridgeA.token))

    // no client -> exit 2
    const none = await runCli(['clients', '--json'], { stateDir: stateEmpty, workspace: ws })
    ok('clients no client exit 2', none.code === 2, none.code)
    ok('clients no client error=not_connected', none.json?.error === 'not_connected', none.json?.error)
    ok('clients no client pure JSON', none.json != null, { parseError: none.parseError })

    // bad tool/schema is an argument error even when no client is running (exit 3, not 2)
    const noClientBadTool = await runCli(['tool', 'call', 'not_a_tool', '--args', '{}', '--json'], { stateDir: stateEmpty, workspace: ws })
    ok('no client + bad tool exit 3', noClientBadTool.code === 3, noClientBadTool.code)
    const noClientBadArgs = await runCli(['tool', 'call', 'path_to', '--args', '{}', '--json'], { stateDir: stateEmpty, workspace: ws })
    ok('no client + bad args exit 3', noClientBadArgs.code === 3, noClientBadArgs.code)

    // tool call get_state
    const state = await runCli(['tool', 'call', 'get_state', '--args', '{"compact":true}', '--json'], { stateDir: stateA, workspace: ws })
    ok('get_state exit 0', state.code === 0, state.code)
    ok('get_state player.name', state.json?.result?.player?.name === 'ParityBot', state.json?.result?.player)
    ok('get_state result.infoTxt is []', JSON.stringify(state.json?.result?.infoTxt) === '[]', state.json?.result?.infoTxt)
    ok('get_state pure JSON', state.json != null && state.lines === 1, { parseError: state.parseError, lines: state.lines })
    ok('get_state stderr has no token', !state.stderr.includes(bridgeA.token))

    // job tool
    const job = await runCli(['tool', 'call', 'path_to', '--args', '{"x":12,"y":64,"z":-4}', '--json'], { stateDir: stateA, workspace: ws })
    ok('path_to exit 0', job.code === 0, job.code)
    ok('path_to returns jobId', typeof job.json?.result?.jobId === 'string' && job.json.result.jobId.length > 0, job.json?.result)

    // unknown tool -> exit 3
    const bad = await runCli(['tool', 'call', 'not_a_tool', '--args', '{}', '--json'], { stateDir: stateA, workspace: ws })
    ok('unknown tool exit 3', bad.code === 3, bad.code)
    ok('unknown tool error=unknown_tool', bad.json?.error === 'unknown_tool', bad.json?.error)

    // bad args -> exit 3
    const badArgs = await runCli(['tool', 'call', 'get_state', '--args', '{oops', '--json'], { stateDir: stateA, workspace: ws })
    ok('bad args exit 3', badArgs.code === 3, badArgs.code)
    ok('bad args error=invalid_args', badArgs.json?.error === 'invalid_args', badArgs.json?.error)

    // missing required schema field -> exit 3 (same class of error as the old MCP zod layer)
    const missing = await runCli(['tool', 'call', 'path_to', '--args', '{}', '--json'], { stateDir: stateA, workspace: ws })
    ok('missing required exit 3', missing.code === 3, missing.code)
    ok('missing required error=invalid_args', missing.json?.error === 'invalid_args', missing.json?.error)

    // --args-file (with spaces in path)
    const argsFile = path.join(root, 'args with space', 'get_state.json')
    fs.mkdirSync(path.dirname(argsFile), { recursive: true })
    fs.writeFileSync(argsFile, JSON.stringify({ compact: true }), 'utf8')
    const fromFile = await runCli(['tool', 'call', 'get_state', '--args-file', argsFile, '--json'], { stateDir: stateA, workspace: ws })
    ok('--args-file exit 0', fromFile.code === 0, fromFile.code)
    ok('--args-file result ok', fromFile.json?.result?.ok === true, fromFile.json?.result?.ok)

    // multi-client: two live, both inWorld -> require --instance unless one state dir is used
    const both = path.join(root, 'state-both')
    fs.mkdirSync(path.join(both, 'instances'), { recursive: true })
    writeInstance({ stateDir: both, port: bridgeA.port, token: bridgeA.token, gameDir: gameA, name: 'a' })
    writeInstance({ stateDir: both, port: bridgeB.port, token: bridgeB.token, gameDir: gameB, name: 'b' })
    const multi = await runCli(['clients', '--json'], { stateDir: both, workspace: ws })
    ok('multi clients exit 0 (list succeeded)', multi.code === 0, multi.code)
    ok('multi clients count=2', multi.json?.count === 2, multi.json?.count)
    ok('multi clients selection ambiguous', multi.json?.selection?.ok === false && multi.json?.selection?.reason === 'multiple_instances', multi.json?.selection)
    const multiCall = await runCli(['tool', 'call', 'get_state', '--args', '{}', '--json'], { stateDir: both, workspace: ws })
    ok('multi tool call exit 2', multiCall.code === 2, multiCall.code)
    ok('multi tool call error=multiple_instances', multiCall.json?.error === 'multiple_instances', multiCall.json?.error)
    const picked = await runCli(['tool', 'call', 'get_state', '--args', '{}', '--instance', 'b', '--json'], { stateDir: both, workspace: ws })
    ok('--instance b exit 0', picked.code === 0, picked.code)
    ok('--instance b selected', picked.json?.result?.ok === true, picked.json?.result?.ok)

    // manual digest/section
    const digest = await runCli(['manual', '--digest', '--json'], { stateDir: stateA, workspace: ws })
    ok('manual digest exit 0', digest.code === 0, digest.code)
    ok('manual digest has sections', Array.isArray(digest.json?.sections) && digest.json.sections.length >= 10, digest.json?.sections?.length)
    const section = await runCli(['manual', '--section', '下矿/远征准备', '--json'], { stateDir: stateA, workspace: ws })
    ok('manual section 下矿/远征准备 non-empty', section.code === 0 && String(section.json?.text || '').includes('背包'), section.json?.text?.slice(0, 40))

    // status
    const status = await runCli(['status', '--json'], { stateDir: stateA, workspace: ws })
    ok('status exit 0', status.code === 0, status.code)
    ok('status connected', status.json?.connected === true, status.json?.connected)
    ok('status legacyPortsOpen=false', status.json?.legacyPortsOpen === false, status.json?.legacyPorts)

    const evidence = {
      ok: fail === 0,
      generatedAt: new Date().toISOString(),
      command: 'node test/m0-cli-smoke.mjs',
      pass,
      fail,
      results,
      stateDir: stateA,
    }
    fs.writeFileSync(path.join(EVIDENCE, 'cli-smoke.json'), JSON.stringify(evidence, null, 2), 'utf8')
    console.log(`\n${pass}/${pass + fail} checks passed`)
    console.log(`evidence: ${path.relative(ROOT, path.join(EVIDENCE, 'cli-smoke.json'))}`)
    return fail === 0 ? 0 : 1
  } finally {
    clearInterval(heartbeat)
    await bridgeA.close()
    await bridgeB.close()
    if (fail === 0) { try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* ignore */ } }
  }
}

main().then((c) => process.exit(c)).catch((e) => {
  console.error('m0-cli-smoke fatal:', e && e.stack ? e.stack : e)
  process.exit(1)
})
