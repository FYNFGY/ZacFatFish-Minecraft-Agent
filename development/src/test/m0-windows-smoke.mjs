#!/usr/bin/env node
/**
 * M0-07 — Windows smoke: spaces, Chinese path, cmd shim, PowerShell 5.1/7, no PATH.
 *
 *   node test/m0-windows-smoke.mjs
 *
 * Everything runs inside the repo (D:\mc\ZFF MC Agent Development\development\src\.m0-win-*), so no system files
 * are touched. Evidence: evidence/m0/windows-smoke.json.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startFakeBridge, writeInstance } from './fake-bridge.mjs'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const CLI = 'D:\\mc\\ZFF MC Agent Development\\development\\src\\src\\plugin\\zff-mc\\src\\cli.mjs'
const SHIM = 'D:\\mc\\ZFF MC Agent Development\\development\\src\\src\\plugin\\zff-mc\\bin\\zff-mc.cmd'
const NODE = process.execPath
const EVIDENCE = path.join(ROOT, 'evidence', 'm0')
const PS51 = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'

let pass = 0
let fail = 0
const rows = []
const ok = (name, cond, detail) => {
  rows.push({ name, ok: !!cond, detail })
  if (cond) pass++
  else { fail++; console.log(`  FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`) }
}

function exec (file, args, { env = {}, cwd = ROOT, timeoutMs = 30000, shell = false, windowsVerbatimArguments = false } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now()
    const p = spawn(file, args, { cwd, windowsHide: true, shell, windowsVerbatimArguments, env: { ...process.env, ...env } })
    let stdout = ''
    let stderr = ''
    p.stdout.on('data', (b) => { stdout += b.toString('utf8') })
    p.stderr.on('data', (b) => { stderr += b.toString('utf8') })
    const timer = setTimeout(() => { try { p.kill() } catch { /* ignore */ } }, timeoutMs)
    p.on('close', (code) => { clearTimeout(timer); resolve({ code, stdout, stderr, ms: Date.now() - t0 }) })
    p.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, stdout, stderr: String(e?.message ?? e), ms: Date.now() - t0 }) })
  })
}

function execCmd (command, { env = {}, cwd = ROOT, timeoutMs = 30000 } = {}) {
  // cmd /s /c needs the whole command wrapped in an extra pair of quotes when it starts
  // with a quoted path; windowsVerbatimArguments keeps Node from escaping them again.
  return exec('C:\\Windows\\System32\\cmd.exe', ['/d', '/s', '/c', `"${command}"`], {
    cwd, windowsVerbatimArguments: true, timeoutMs, env,
  })
}

function lastJson (text) {
  const lines = String(text || '').trim().split(/\r?\n/).filter(Boolean)
  for (let i = lines.length - 1; i >= 0; i--) {
    try { return JSON.parse(lines[i]) } catch { /* next */ }
  }
  return null
}

async function main () {
  fs.mkdirSync(EVIDENCE, { recursive: true })
  const tag = `m0-win-${Date.now().toString(36)}`
  const root = path.join(ROOT, tag)
  const workspace = path.join(root, '中文 工作 目录')
  const stateDir = path.join(root, '实例 状态')
  const gameDir = path.join(root, '游戏 目录')
  const argsFile = path.join(root, '参数 文件.json')
  for (const d of [workspace, stateDir, gameDir, path.dirname(argsFile)]) fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(argsFile, JSON.stringify({ compact: true }), 'utf8')

  const bridge = await startFakeBridge({ gameDir, token: 'win-token' })
  writeInstance({ stateDir, port: bridge.port, token: bridge.token, gameDir, name: 'inst' })
  const hb = setInterval(() => writeInstance({ stateDir, port: bridge.port, token: bridge.token, gameDir, name: 'inst' }), 3000)
  hb.unref?.()

  try {
    // 1. Node CLI direct, Chinese + spaces in workspace/state dir
    const direct = await exec(NODE, [CLI, 'tool', 'call', 'get_state', '--args-file', argsFile, '--state-dir', stateDir, '--workspace', workspace, '--json'])
    const directJson = lastJson(direct.stdout)
    ok('node CLI: spaces/Chinese path exit 0', direct.code === 0, direct.code)
    ok('node CLI: stdout JSON', directJson?.ok === true && directJson?.result?.player?.name === 'ParityBot', directJson?.result?.player)
    ok('node CLI: workspace echoed', directJson?.meta?.workspace === workspace, directJson?.meta?.workspace)
    ok('node CLI: no token in stderr', !direct.stderr.includes(bridge.token))

    // 2. cmd.exe shim directly
    const shim = await execCmd(`"${SHIM}" version --json`, { env: { ...process.env, ZFF_MC_NODE: NODE } })
    const shimJson = lastJson(shim.stdout)
    ok('cmd shim: version exit 0', shim.code === 0, shim.code)
    ok('cmd shim: pure JSON', shimJson?.ok === true && shimJson?.tools === 129, { shimJson, stderr: shim.stderr.slice(0, 300) })

    // 3. cmd shim with spaces/Chinese + --args-file
    const shimCall = await execCmd(
      `"${SHIM}" tool call get_state --args-file "${argsFile}" --state-dir "${stateDir}" --workspace "${workspace}" --json`,
      { env: { ...process.env, ZFF_MC_NODE: NODE } },
    )
    const shimCallJson = lastJson(shimCall.stdout)
    ok('cmd shim: call exit 0', shimCall.code === 0, shimCall.code)
    ok('cmd shim: call JSON', shimCallJson?.result?.player?.name === 'ParityBot', shimCallJson?.result?.player)

    // 4. PowerShell 5.1
    const psScript = `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [System.Text.UTF8Encoding]::new($false); & '${SHIM}' tool call get_state --args-file '${argsFile}' --state-dir '${stateDir}' --workspace '${workspace}' --json`
    const ps51 = await exec(PS51, ['-NoProfile', '-NonInteractive', '-Command', psScript], { env: { ZFF_MC_NODE: NODE } })
    const ps51Json = lastJson(ps51.stdout)
    ok('PowerShell 5.1: exit 0', ps51.code === 0, { code: ps51.code, stderr: ps51.stderr.slice(0, 300) })
    ok('PowerShell 5.1: JSON result', ps51Json?.result?.player?.name === 'ParityBot', { json: ps51Json, stdout: ps51.stdout.slice(0, 300) })

    // 4b. PowerShell 5.1 with inline JSON args (native argv often strips the inner quotes;
    //     the CLI has a lenient parser for exactly this case).
    const psInlineScript = `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [System.Text.UTF8Encoding]::new($false); & '${SHIM}' tool call get_state --args '{"compact":true}' --state-dir '${stateDir}' --workspace '${workspace}' --json`
    const psInline = await exec(PS51, ['-NoProfile', '-NonInteractive', '-Command', psInlineScript], { env: { ZFF_MC_NODE: NODE } })
    const psInlineJson = lastJson(psInline.stdout)
    ok('PowerShell 5.1 inline --args: exit 0', psInline.code === 0, { code: psInline.code, stdout: psInline.stdout.slice(0, 300), stderr: psInline.stderr.slice(0, 300) })
    ok('PowerShell 5.1 inline --args: JSON result', psInlineJson?.result?.player?.name === 'ParityBot', { json: psInlineJson, stdout: psInline.stdout.slice(0, 300) })

    // 5. PowerShell 7 (available on this machine?) — skip with explicit evidence if absent.
    const pwsh = ['C:\\Program Files\\PowerShell\\7\\pwsh.exe', 'C:\\Program Files\\PowerShell\\7-preview\\pwsh.exe', 'pwsh.exe']
    let pwshOk = null
    for (const p of pwsh) {
      const probe = await exec(p, ['-NoProfile', '-NonInteractive', '-Command', '$PSVersionTable.PSVersion.ToString()'])
      if (probe.code === 0) {
        const run = await exec(p, ['-NoProfile', '-NonInteractive', '-Command', psScript], { env: { ZFF_MC_NODE: NODE } })
        const j = lastJson(run.stdout)
        pwshOk = run.code === 0 && j?.result?.player?.name === 'ParityBot'
        ok('PowerShell 7: JSON result', pwshOk, { code: run.code, stdout: run.stdout.slice(0, 300), stderr: run.stderr.slice(0, 300) })
        break
      }
    }
    if (pwshOk === null) rows.push({ name: 'PowerShell 7: not installed (skipped)', ok: true, skipped: 'pwsh7_not_installed' })

    // 6. No PATH, with ZFF_MC_NODE: shim must still run.
    const noPath = await execCmd(`"${SHIM}" version --json`, { env: { ...process.env, PATH: '', ZFF_MC_NODE: NODE } })
    const noPathJson = lastJson(noPath.stdout)
    ok('no PATH + ZFF_MC_NODE: exit 0', noPath.code === 0, { code: noPath.code, stdout: noPath.stdout.slice(0, 300), stderr: noPath.stderr.slice(0, 300) })
    ok('no PATH + ZFF_MC_NODE: JSON', noPathJson?.ok === true, noPathJson)

    // 7. No PATH and no ZFF_MC_NODE: clear JSON error, exit 3.
    const noNodeEnv = { ...process.env, PATH: '' }
    delete noNodeEnv.ZFF_MC_NODE
    const noNode = await execCmd(`"${SHIM}" version --json`, { env: noNodeEnv })
    const noNodeJson = lastJson(noNode.stdout)
    ok('no PATH + no node: exit 3', noNode.code === 3, noNode.code)
    ok('no PATH + no node: JSON error', noNodeJson?.error === 'node_not_found', { stdout: noNode.stdout.slice(0, 300), stderr: noNode.stderr.slice(0, 300) })

    const evidence = {
      ok: fail === 0,
      generatedAt: new Date().toISOString(),
      command: 'node test/m0-windows-smoke.mjs',
      pass,
      fail,
      powershell5: PS51,
      powershell7: pwshOk === null ? 'skipped_not_installed' : 'ok',
      rows,
      paths: { root, workspace, stateDir, gameDir, argsFile },
    }
    fs.writeFileSync(path.join(EVIDENCE, 'windows-smoke.json'), JSON.stringify(evidence, null, 2), 'utf8')
    console.log(`\n${pass}/${pass + fail} checks passed (pwsh7=${evidence.powershell7})`)
    console.log(`evidence: ${path.relative(ROOT, path.join(EVIDENCE, 'windows-smoke.json'))}`)
    return fail === 0 ? 0 : 1
  } finally {
    clearInterval(hb)
    await bridge.close()
    if (fail === 0) { try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* ignore */ } }
  }
}

main().then((c) => process.exit(c)).catch((e) => {
  console.error('m0-windows-smoke fatal:', e && e.stack ? e.stack : e)
  process.exit(1)
})
