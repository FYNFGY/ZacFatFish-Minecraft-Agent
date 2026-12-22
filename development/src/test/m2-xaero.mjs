#!/usr/bin/env node
/**
 * M2 — Xaero optional detection + query_xaero_map preflight/contract.
 *
 *   node test/m2-xaero.mjs
 *
 * Real-map image generation is tested separately against a headed singleplayer client
 * (evidence/m2/real-singleplayer.json); this suite keeps the transport/contract deterministic.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startFakeBridge, writeInstance } from './fake-bridge.mjs'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const CLI = 'D:\\mc\\ZFF MC Agent Development\\development\\src\\src\\plugin\\zff-mc\\src\\cli.mjs'
const EVIDENCE = path.join(ROOT, 'evidence', 'm2')
const NODE = process.execPath
let pass = 0
let fail = 0
const results = []
const ok = (name, cond, detail) => {
  if (cond) { pass++; results.push({ name, ok: true }) } else { fail++; results.push({ name, ok: false, detail }); console.log(`  FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`) }
}

function runCli (args, { stateDir, workspace, timeoutMs = 30000 } = {}) {
  return new Promise((resolve) => {
    const p = spawn(NODE, [CLI, ...args, '--state-dir', stateDir, '--workspace', workspace], { windowsHide: true })
    let stdout = ''
    let stderr = ''
    p.stdout.on('data', (b) => { stdout += b.toString('utf8') })
    p.stderr.on('data', (b) => { stderr += b.toString('utf8') })
    const timer = setTimeout(() => { try { p.kill() } catch { /* ignore */ } }, timeoutMs)
    p.on('close', (code) => {
      clearTimeout(timer)
      const lines = stdout.trim().split(/\r?\n/).filter(Boolean)
      let json = null
      try { json = lines.length ? JSON.parse(lines[lines.length - 1]) : null } catch { /* keep null */ }
      resolve({ code, stdout, stderr, json })
    })
  })
}

async function withBridge (opts, fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-m2-'))
  const game = path.join(root, 'game')
  const state = path.join(root, 'state')
  const ws = path.join(root, 'ws')
  for (const d of [game, ws, state]) fs.mkdirSync(d, { recursive: true })
  const bridge = await startFakeBridge({ gameDir: game, token: 'm2-token', ...opts })
  writeInstance({ stateDir: state, port: bridge.port, token: bridge.token, gameDir: game, name: 'inst' })
  const hb = setInterval(() => writeInstance({ stateDir: state, port: bridge.port, token: bridge.token, gameDir: game, name: 'inst' }), 3000)
  hb.unref?.()
  try { return await fn({ bridge, state, ws }) } finally { clearInterval(hb); await bridge.close(); try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* ignore */ } }
}

const call = (tool, args, ctx) => runCli(['tool', 'call', tool, '--args', JSON.stringify(args), '--json'], { stateDir: ctx.state, workspace: ctx.ws })

async function main () {
  fs.mkdirSync(EVIDENCE, { recursive: true })

  await withBridge({ mapInstalled: true }, async (ctx) => {
    const st = await runCli(['map-status', '--json'], { stateDir: ctx.state, workspace: ctx.ws })
    ok('map-status installed=true', st.code === 0 && st.json?.map?.installed === true, st.json)
    const full = await call('query_xaero_map', { a: 8, mode: 'Full' }, ctx)
    ok('query_xaero_map Full a=8', full.code === 0 && full.json?.result?.width === 2048 && full.json?.result?.height === 2048, full.json)
    ok('query_xaero_map 8x8 chunks = 128 blocks', full.json?.result?.chunks === 8 && full.json?.result?.blocks === 128, full.json?.result)
    ok('query_xaero_map path fixed', String(full.json?.result?.path || '').endsWith('/zff_map/query_xaero_map.png'), full.json?.result?.path)
    ok('query_xaero_map entities metadata', full.json?.result?.entities === 3, full.json?.result)
    ok('query_xaero_map hillshade+contours', full.json?.result?.hillshade === true && full.json?.result?.contours === true && full.json?.result?.contourStep === 5, full.json?.result)
    const layered = await call('query_xaero_map', { a: 8, mode: 'Layered', y: 64 }, ctx)
    ok('query_xaero_map Layered y=64', layered.code === 0 && layered.json?.result?.y === 64, layered.json)
    const missing = await call('query_xaero_map', { a: 8, mode: 'Layered' }, ctx)
    ok('Layered missing y rejected', missing.code === 1 && missing.json?.error === 'invalid_args', missing.json)
    const tooBig = await call('query_xaero_map', { a: 17, mode: 'Full' }, ctx)
    ok('a>16 rejected before bridge', tooBig.code === 3 && tooBig.json?.error === 'invalid_args', tooBig.json)
    const env = await call('env_read', {}, ctx)
    ok('env_read MAP available', String(env.json?.result?.infoTxt || '').includes('MAP: Xaero detected'), env.json?.result?.infoTxt)
  })

  await withBridge({ mapInstalled: false }, async (ctx) => {
    const st = await runCli(['map-status', '--json'], { stateDir: ctx.state, workspace: ctx.ws })
    ok('map-status installed=false but available=true', st.code === 0 && st.json?.map?.installed === false && st.json?.map?.available === true, st.json)
    const r = await call('query_xaero_map', { a: 4, mode: 'Full' }, ctx)
    ok('no Xaero -> generic map still works', r.code === 0 && r.json?.result?.width === 1024 && r.json?.result?.blocks === 64, r.json)
    ok('no Xaero -> map RPC is called', ctx.bridge.state.calls.query_xaero_map === 1, ctx.bridge.state.calls)
    const env = await call('env_read', {}, ctx)
    ok('env_read MAP no dependency', String(env.json?.result?.infoTxt || '').includes('generic map available'), env.json?.result?.infoTxt)
  })

  const evidence = { ok: fail === 0, generatedAt: new Date().toISOString(), command: 'node test/m2-xaero.mjs', pass, fail, results }
  fs.writeFileSync(path.join(EVIDENCE, 'xaero-contract.json'), JSON.stringify(evidence, null, 2), 'utf8')
  console.log(`\n${pass}/${pass + fail} checks passed`)
  console.log(`evidence: ${path.relative(ROOT, path.join(EVIDENCE, 'xaero-contract.json'))}`)
  return fail === 0 ? 0 : 1
}

main().then((c) => process.exit(c)).catch((e) => { console.error(e && e.stack ? e.stack : e); process.exit(1) })
