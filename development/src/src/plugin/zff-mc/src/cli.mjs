#!/usr/bin/env node
/**
 * zff-mc —— Windows CLI for the ZFF MC tool core.
 *
 *   zff-mc status [--json]
 *   zff-mc clients [--json] [--include-expired]
 *   zff-mc tool list [--json]
 *   zff-mc tool schema <name> [--json]
 *   zff-mc tool call <name> --args '<json>' | --args-file <path>
 *   zff-mc manual [--digest] [--section <name>] [--json]
 *   zff-mc version [--json]
 *
 * stdout is **JSON only** for every command except `manual` without --json (which is text).
 * Logs / diagnostics go to stderr. The bridge token is read from the instance registration
 * file and is never printed, logged or embedded in an error.
 *
 * Exit codes: 0 success · 1 tool/business failure · 2 no client/connection ·
 *             3 bad arguments/tool name · 4 timeout.
 */
import crypto from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  BridgeClient, defaultStateDir, instancesDir, selectInstance, codeOf,
} from './tool-core/bridge-client.mjs'
import { createToolRuntime, RUNTIME_VERSION } from './tool-core/runtime.mjs'
import { TOOL_COUNT } from './tool-core/tools.mjs'
import { versionCheck } from './tool-core/version.mjs'
import { validateJsonSchemaArgs } from './tool-core/schema.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PLUGIN_ROOT = path.resolve(HERE, '..')
const CLI_VERSION = (() => {
  try { return JSON.parse(readFileSync(path.join(PLUGIN_ROOT, 'package.json'), 'utf8')).version || 'unknown' } catch { return 'unknown' }
})()

const EXIT = { OK: 0, TOOL: 1, CONNECTION: 2, ARGS: 3, TIMEOUT: 4 }

class CliError extends Error {
  constructor (code, message, exitCode = EXIT.ARGS, extra = {}) {
    super(message)
    this.code = code
    this.exitCode = exitCode
    this.extra = extra
  }
}

function out (obj) {
  process.stdout.write(JSON.stringify(obj) + '\n')
}

function fail (err, meta = {}) {
  const code = err instanceof CliError ? err.exitCode : EXIT.ARGS
  const body = {
    ok: false,
    error: err.code || 'error',
    message: err.message || String(err),
    code,
    ...(err && err.extra ? err.extra : {}),
    ...(meta && Object.keys(meta).length ? { meta } : {}),
  }
  out(body)
  return code
}

function sleep (ms) { return new Promise((r) => setTimeout(r, ms)) }

/** Lenient JSON for PowerShell 5.1, which strips inner double quotes from native argv. */
export function parseJsonArg (raw) {
  let text = String(raw == null ? '' : raw).trim()
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1)
  if (!text) return {}
  if ((text.startsWith("'") && text.endsWith("'")) || (text.startsWith('"') && text.endsWith('"'))) text = text.slice(1, -1)
  try { return JSON.parse(text) } catch { /* try repairs */ }
  const repaired = text
    .replace(/([{,]\s*)([A-Za-z_][A-Za-z0-9_.-]*)(\s*:)/g, '$1"$2"$3')
    .replace(/'([^']*)'/g, '"$1"')
  try { return JSON.parse(repaired) } catch (e) {
    throw new CliError('invalid_args', `--args is not valid JSON: ${e.message}`, EXIT.ARGS, { input: text.slice(0, 200) })
  }
}

function takeOption (argv, name, { required = false, defaultValue = undefined } = {}) {
  const i = argv.indexOf(name)
  if (i < 0) {
    if (required) throw new CliError('missing_argument', `${name} is required`, EXIT.ARGS)
    return defaultValue
  }
  const v = argv[i + 1]
  if (v === undefined || String(v).startsWith('--')) {
    if (required) throw new CliError('missing_argument', `${name} needs a value`, EXIT.ARGS)
    return defaultValue
  }
  return v
}

function hasFlag (argv, name) { return argv.includes(name) }

function parseCommon (argv) {
  return {
    workspace: path.resolve(String(takeOption(argv, '--workspace', { defaultValue: process.env.ZFF_WORKSPACE || process.env.MC_WORKSPACE || process.cwd() }))),
    stateDir: takeOption(argv, '--state-dir', { defaultValue: process.env.MC_STATE_DIR || defaultStateDir() }),
    instanceFile: takeOption(argv, '--instance-file', { defaultValue: null }),
    tokenFile: takeOption(argv, '--token-file', { defaultValue: null }),
    json: hasFlag(argv, '--json'),
  }
}

function makeClient (common) {
  return new BridgeClient({
    stateDir: common.stateDir,
    instanceFile: common.instanceFile,
    tokenFile: common.tokenFile,
    workspace: common.workspace,
  })
}

/** Human-friendly, token-free instance view. */
function publicClient (i) {
  if (!i) return null
  const id = i.id ?? (i.file ? String(i.file).replace(/\.json$/i, '') : null)
  return {
    id,
    port: i.port ?? null,
    username: i.username ?? null,
    account: i.account ?? null,
    inWorld: i.inWorld ?? null,
    reachable: i.reachable === true,
    live: i.live === true,
    ageMs: i.ageMs ?? null,
    heartbeatAt: i.heartbeatAt ?? null,
    gameDir: i.gameDir ?? null,
    loader: i.loader ?? null,
    mcVersion: i.mcVersion ?? null,
    bridgeVersion: i.bridgeVersion ?? null,
    file: i.file ?? null,
  }
}

function pickInstance (list, opts) {
  return selectInstance(list, opts)
}

async function resolveClient (common, argv) {
  // Explicit instance file wins: it is the documented escape hatch for a stale heartbeat.
  if (common.instanceFile) {
    const c = makeClient(common)
    const probed = await c.attach({ instanceFile: common.instanceFile, tokenFile: common.tokenFile })
    return { client: c, instance: publicClient({ ...probed, id: path.basename(common.instanceFile, '.json'), live: true, reachable: true, inWorld: probed.info && probed.info.inWorld, username: probed.info && probed.info.player }), candidates: [] }
  }
  const explicitPort = takeOption(argv, '--port', { defaultValue: null })
  if (explicitPort) {
    if (!common.tokenFile) throw new CliError('missing_argument', '--port needs --token-file (tokens are never accepted inline)', EXIT.ARGS)
    const c = makeClient(common)
    const probed = await c.attach({ port: Number(explicitPort), tokenFile: common.tokenFile })
    return { client: c, instance: publicClient({ ...probed, id: `port-${explicitPort}`, live: true, reachable: true, inWorld: probed.info && probed.info.inWorld, username: probed.info && probed.info.player }), candidates: [] }
  }
  const instanceId = takeOption(argv, '--instance', { defaultValue: null })
  const playerName = takeOption(argv, '--player', { defaultValue: process.env.ZFF_PLAYER || null })
  const client = makeClient(common)
  const includeExpired = !!instanceId
  const probes = await client.describeInstances(includeExpired, { instanceId, includeMeta: true })
  const live = probes.filter((x) => x.live !== false && x.reachable !== false)
  const selection = pickInstance(live, { instanceId, playerName })
  if (!selection.ok) {
    const err = new CliError(selection.reason, selection.message, EXIT.CONNECTION, {
      candidates: (selection.candidates || probes).map(publicClient),
      stateDir: instancesDir(common.stateDir),
    })
    throw err
  }
  // Pin the chosen registration so a racing heartbeat cannot switch clients mid-call.
  await client.attach({ instanceFile: selection.instance.path })
  return { client, instance: publicClient(selection.instance), candidates: live.map(publicClient) }
}

function metaOf (instance, startedAt, extra = {}) {
  return {
    instance: instance ? (instance.username || instance.id || `port-${instance.port}`) : null,
    instanceId: instance ? instance.id : null,
    port: instance ? instance.port : null,
    username: instance ? instance.username : null,
    inWorld: instance ? instance.inWorld : null,
    workspace: path.resolve(extra.workspace || process.cwd()),
    tool: extra.tool || null,
    ms: Date.now() - startedAt,
  }
}


/** Local TCP probe for the old (now removed) daemon ports in status output. */
function portOpen (port, timeoutMs = 250) {
  return new Promise((resolve) => {
    let settled = false
    const socket = net.createConnection({ host: '127.0.0.1', port })
    const finish = (open) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(open)
    }
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

async function cmdStatus (argv) {
  const t0 = Date.now()
  const common = parseCommon(argv)
  const client = makeClient(common)
  const instanceId = takeOption(argv, '--instance', { defaultValue: null })
  const probes = await client.describeInstances(false, { instanceId, includeMeta: true })
  const live = probes.filter((x) => x.live !== false && x.reachable !== false)
  const selection = pickInstance(live, {
    instanceId: takeOption(argv, '--instance', { defaultValue: null }),
    playerName: takeOption(argv, '--player', { defaultValue: process.env.ZFF_PLAYER || null }),
  })
  const ports = {}
  for (const p of [57610, 57611, 57612]) ports[p] = await portOpen(p)
  const manual = findManual(common.workspace)
  let map = null
  if (selection.ok) {
    try {
      const c = new BridgeClient({
        stateDir: common.stateDir,
        instanceFile: path.join(instancesDir(common.stateDir), selection.instance.file),
        workspace: common.workspace,
      })
      map = await c.rpc('map_status', {}, 3)
    } catch (e) {
      map = { ok: false, error: codeOf(e), message: e && e.message ? e.message : String(e) }
    }
  }
  const body = {
    ok: true,
    name: 'zff-mc',
    version: CLI_VERSION,
    runtimeVersion: RUNTIME_VERSION,
    node: process.version,
    platform: process.platform,
    workspace: common.workspace,
    stateDir: instancesDir(common.stateDir),
    connected: selection.ok === true,
    selected: selection.ok ? publicClient(selection.instance) : null,
    selection: selection.ok ? { ok: true } : { ok: false, reason: selection.reason, message: selection.message },
    clients: probes.map(publicClient),
    count: live.length,
    legacyPorts: ports,
    legacyPortsOpen: Object.values(ports).some(Boolean),
    manual: manual ? { path: manual.path, version: manual.version, bytes: manual.bytes } : null,
    map,
    versionCheck: selection.ok ? versionCheck({ bridgeVersion: selection.instance.bridgeVersion }) : null,
    tools: TOOL_COUNT,
    ms: Date.now() - t0,
  }
  out(body)
  return EXIT.OK
}

async function cmdMapStatus (argv) {
  const t0 = Date.now()
  const common = parseCommon(argv)
  const client = makeClient(common)
  const instanceId = takeOption(argv, '--instance', { defaultValue: null })
  const probes = await client.describeInstances(false, { instanceId, includeMeta: true })
  const live = probes.filter((x) => x.live !== false && x.reachable !== false)
  const selection = pickInstance(live, {
    instanceId: takeOption(argv, '--instance', { defaultValue: null }),
    playerName: takeOption(argv, '--player', { defaultValue: process.env.ZFF_PLAYER || null }),
  })
  if (!selection.ok) {
    out({ ok: false, error: selection.reason || 'not_connected', message: selection.message, count: live.length, ms: Date.now() - t0 })
    return EXIT.CONNECTION
  }
  try {
    const c = new BridgeClient({
      stateDir: common.stateDir,
      instanceFile: path.join(instancesDir(common.stateDir), selection.instance.file),
      workspace: common.workspace,
    })
    out({ ok: true, map: await c.rpc('map_status', {}, 5), instance: publicClient(selection.instance), ms: Date.now() - t0 })
    return EXIT.OK
  } catch (e) {
    out({ ok: false, error: codeOf(e), message: e && e.message ? e.message : String(e), ms: Date.now() - t0 })
    return EXIT.FAIL
  }
}

async function cmdClients (argv) {
  const t0 = Date.now()
  const common = parseCommon(argv)
  const client = makeClient(common)
  const includeExpired = hasFlag(argv, '--include-expired')
  const instanceId = takeOption(argv, '--instance', { defaultValue: null })
  const probes = await client.describeInstances(includeExpired, { instanceId, includeMeta: true })
  const live = probes.filter((x) => x.live !== false && x.reachable !== false)
  const selection = pickInstance(live, {
    instanceId: takeOption(argv, '--instance', { defaultValue: null }),
    playerName: takeOption(argv, '--player', { defaultValue: process.env.ZFF_PLAYER || null }),
  })
  out({
    ok: live.length > 0,
    count: live.length,
    stateDir: instancesDir(common.stateDir),
    clients: probes.map(publicClient),
    selected: selection.ok ? publicClient(selection.instance) : null,
    selection: selection.ok ? { ok: true } : { ok: false, reason: selection.reason, message: selection.message },
    ...(live.length ? {} : { error: 'not_connected', message: 'no live Minecraft bridge registration' }),
    meta: { workspace: common.workspace, ms: Date.now() - t0 },
  })
  return live.length ? EXIT.OK : EXIT.CONNECTION
}

function findManual (workspace) {
  const candidates = [
    process.env.ZFF_MC_MANUAL,
    path.join(PLUGIN_ROOT, 'AI PLAYER MANUEL.md'),
    path.join(path.resolve(workspace || '.'), 'AI PLAYER MANUEL.md'),
    'D:\\mc\\ZFF MC Agent Development\\development\\src\\AI PLAYER MANUEL.md',
  ].filter(Boolean)
  for (const p of candidates) {
    try {
      if (existsSync(p) && statSync(p).isFile()) {
        const text = readFileSync(p, 'utf8').replace(/^\uFEFF/, '')
        const hash = crypto.createHash('sha256').update(text, 'utf8').digest('hex')
        return { path: path.resolve(p), text, bytes: Buffer.byteLength(text, 'utf8'), hash, version: hash.slice(0, 12) }
      }
    } catch { /* next */ }
  }
  return null
}

function parseSections (text) {
  const sections = []
  const lines = String(text || '').split(/\r?\n/)
  let cur = null
  for (const line of lines) {
    const m = /^##\s+(.+?)\s*$/.exec(line)
    if (m) {
      const title = m[1]
      const id = (/^([0-9]+(?:\.[0-9]+)*|[A-Za-z]+(?:-[A-Za-z0-9]+)*)\b/.exec(title) || [])[1] || title
      cur = { id, title, level: 2, lines: [] }
      sections.push(cur)
    } else if (cur) {
      cur.lines.push(line)
    }
  }
  return sections.map((s) => ({ id: s.id, title: s.title, level: s.level, text: s.lines.join('\n').trim() }))
}

function manualDigest (manual, sections) {
  const summary = sections.slice(0, 20).map((s) => `${s.id} ${s.title}`).join(' · ')
  return [
    `# AI PLAYER MANUEL digest (v${manual.version}, ${manual.bytes} bytes)`,
    `path: ${manual.path}`,
    `sections: ${summary}`,
    'rules: 先预检再动手；先感知再猜；一回合一个任务单元；token/坐标以工具返回为准。',
  ].join('\n')
}

async function cmdManual (argv) {
  const common = parseCommon(argv)
  const manual = findManual(common.workspace)
  if (!manual) throw new CliError('manual_not_found', 'AI PLAYER MANUEL.md not found', EXIT.ARGS, { workspace: common.workspace })
  const sections = parseSections(manual.text)
  const wantDigest = hasFlag(argv, '--digest')
  const sectionName = takeOption(argv, '--section', { defaultValue: null })
  let text = manual.text
  let section = null
  if (sectionName) {
    section = sections.find((s) => s.id === String(sectionName)) || sections.find((s) => s.title.includes(String(sectionName)))
    if (!section) throw new CliError('section_not_found', `manual section not found: ${sectionName}`, EXIT.ARGS, { sections: sections.map((s) => ({ id: s.id, title: s.title })) })
    text = `## ${section.title}\n\n${section.text}`
  } else if (wantDigest) {
    text = manualDigest(manual, sections)
  }
  if (common.json) {
    out({
      ok: true,
      command: 'manual',
      path: manual.path,
      version: manual.version,
      hash: manual.hash,
      bytes: manual.bytes,
      digest: manualDigest(manual, sections),
      sections: sections.map((s) => ({ id: s.id, title: s.title })),
      section: section ? { id: section.id, title: section.title } : null,
      text,
    })
  } else {
    process.stdout.write(text.endsWith('\n') ? text : text + '\n')
  }
  return EXIT.OK
}

async function cmdVersion (argv) {
  const common = parseCommon(argv)
  const manual = findManual(common.workspace)
  out({
    ok: true,
    name: 'zff-mc',
    version: CLI_VERSION,
    runtimeVersion: RUNTIME_VERSION,
    protocol: 1,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    pluginRoot: PLUGIN_ROOT,
    workspace: common.workspace,
    tools: TOOL_COUNT,
    manual: manual ? { path: manual.path, version: manual.version, bytes: manual.bytes } : null,
  })
  return EXIT.OK
}

function makeRuntime (common, client) {
  return createToolRuntime({
    workspace: common.workspace,
    stateDir: common.stateDir,
    bridge: client,
    log: (m) => process.stderr.write(String(m) + '\n'),
    persistChat: true,
  })
}

async function cmdTool (argv) {
  const sub = argv[1]
  if (sub === 'list') {
    const common = parseCommon(argv)
    const rt = createToolRuntime({ workspace: common.workspace, stateDir: common.stateDir })
    if (hasFlag(argv, '--manifest')) {
      out({ ok: true, manifest: rt.manifest() })
      return EXIT.OK
    }
    const full = hasFlag(argv, '--full')
    const tools = rt.listTools({ full })
    out({ ok: true, count: tools.length, tools })
    return EXIT.OK
  }
  if (sub === 'schema') {
    const requested = argv[2]
    if (!requested) throw new CliError('missing_argument', 'tool schema <name> is required', EXIT.ARGS)
    const common = parseCommon(argv)
    const rt = createToolRuntime({ workspace: common.workspace, stateDir: common.stateDir })
    const name = rt.getTool(requested) ? requested : rt.resolveToolName(requested)
    const tool = rt.getTool(name)
    if (!tool) throw new CliError('unknown_tool', `unknown tool: ${requested}`, EXIT.ARGS)
    out({ ok: true, name: tool.name, aliasOf: name === requested ? undefined : name, description: tool.description, schema: tool.schema })
    return EXIT.OK
  }
  if (sub === 'call') {
    const name = argv[2]
    if (!name) throw new CliError('missing_argument', 'tool call <name> is required', EXIT.ARGS)
    const t0 = Date.now()
    const common = parseCommon(argv)
    const argsFile = takeOption(argv, '--args-file', { defaultValue: null })
    let args
    if (argsFile) {
      const p = argsFile === '-' ? null : path.resolve(argsFile)
      const raw = p ? readFileSync(p, 'utf8') : readFileSync(0, 'utf8')
      args = parseJsonArg(raw)
    } else {
      args = parseJsonArg(takeOption(argv, '--args', { defaultValue: process.env.MC_ARGS || '{}' }))
    }
    const timeoutSec = Number(takeOption(argv, '--timeout', { defaultValue: null }))
    if (Number.isFinite(timeoutSec) && timeoutSec > 0 && args.timeoutSeconds == null) args.timeoutSeconds = timeoutSec
    // Validate the tool name/schema BEFORE connecting: a typo must be exit 3 even when no client is up.
    const catalog = createToolRuntime({ workspace: common.workspace, stateDir: common.stateDir })
    const actualName = catalog.getTool(name) ? name : catalog.resolveToolName(name)
    const spec = catalog.getTool(actualName)
    if (!spec) throw new CliError('unknown_tool', `unknown tool: ${name}`, EXIT.ARGS)
    const violations = validateJsonSchemaArgs(spec.schema, args)
    if (violations.length) throw new CliError('invalid_args', `invalid arguments for ${name}: ${violations.join('; ')}`, EXIT.ARGS, { violations })
    const { client, instance } = await resolveClient(common, argv)
    const rt = makeRuntime(common, client)
    await rt.init()
    // Chat is pull-only without the daemon: drain the bridge's recent lines into the hub first.
    if (['chat_turn', 'chat_history', 'zff_chat_stats', 'query_event'].includes(actualName)) {
      try { await rt.pollChat(true) } catch { /* chat is best effort */ }
    }
    const wallMs = Number.isFinite(timeoutSec) && timeoutSec > 0 ? Math.max(5, timeoutSec) * 1000 + 5_000 : 0
    let r
    if (wallMs) {
      r = await Promise.race([
        rt.invoke(actualName, args, {}),
        sleep(wallMs).then(() => ({ ok: false, timeout: true })),
      ])
      if (r.timeout) {
        out({ ok: false, error: 'timeout', message: `tool ${name} did not finish within ${timeoutSec}s`, code: EXIT.TIMEOUT, meta: metaOf(instance, t0, { workspace: common.workspace, tool: actualName }) })
        return EXIT.TIMEOUT
      }
    } else {
      r = await rt.invoke(actualName, args, {})
    }
    const meta = metaOf(instance, t0, { workspace: common.workspace, tool: actualName })
    if (name !== actualName) meta.aliasOf = actualName
    if (!r.ok) {
      out({ ...r.error, infoTxt: r.infoTxt, meta })
      const code = r.error && r.error.error === 'timeout' ? EXIT.TIMEOUT
        : r.error && r.error.error === 'unknown_tool' ? EXIT.ARGS
          : ['not_loaded', 'not_connected', 'disconnected', 'no_permission'].includes(r.error && r.error.error) ? EXIT.CONNECTION
            : EXIT.TOOL
      return code
    }
    let value = r.value
    // Binary screenshot result: CLI has no image channel, so return its JSON metadata only.
    if (value && value.__bridgeContent) {
      const text = rt.textOfBinary(value)
      value = text == null ? { ok: true } : text
    }
    out({ ok: !(value && value.ok === false), result: value, ...(value && value.ok === false ? { error: value.error || 'tool_failed', message: value.message || null } : {}), meta })
    if (value && value.ok === false) return EXIT.TOOL
    return EXIT.OK
  }
  throw new CliError('unknown_command', 'usage: zff-mc tool <list|schema|call>', EXIT.ARGS)
}

function toolJobId (value) {
  if (!value || typeof value !== 'object') return null
  return value.jobId || value.job?.jobId || value.value?.jobId || null
}

async function toolValue (rt, name, args) {
  const r = await rt.invoke(name, args, {})
  if (!r.ok) {
    throw new CliError(r.error?.error || 'tool_failed', r.error?.message || `${name} failed`, EXIT.TOOL, {
      tool: name,
      detail: r.error || null,
    })
  }
  return r.value
}

async function waitToolJob (rt, jobId, timeoutMs) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const v = await toolValue(rt, 'job_status', { jobId })
    if (v && ['done', 'failed', 'cancelled'].includes(v.state)) return v
    await sleep(750)
  }
  throw new CliError('timeout', `job ${jobId} did not finish within ${Math.round(timeoutMs / 1000)}s`, EXIT.TIMEOUT, { jobId })
}

/**
 * zff-mc surface-route [--execute] [--radius 64] [--timeout 180]
 *
 * Finds a reachable grass/air surface, then optionally walks there. Dry-run by
 * default. The same sequence is exposed in .zff/scripts/surface-route.transaction.js
 * for run_script.
 */
async function cmdSurfaceRoute (argv) {
  const t0 = Date.now()
  const common = parseCommon(argv)
  const execute = hasFlag(argv, '--execute')
  const radius = Math.max(1, Math.min(64, Number(takeOption(argv, '--radius', { defaultValue: 64 })) || 64))
  const pathTimeoutSec = Math.max(10, Math.min(600, Number(takeOption(argv, '--timeout', { defaultValue: 180 })) || 180))
  const { client, instance } = await resolveClient(common, argv)
  const rt = makeRuntime(common, client)
  await rt.init()

  const sequence = []
  const state = await toolValue(rt, 'get_state', {})
  const p = state?.player
  if (!p) throw new CliError('not_loaded', 'player state unavailable', EXIT.CONNECTION)
  sequence.push({ step: 'get_state', player: { x: p.x, y: p.y, z: p.z } })

  const feet = [p.blockX, p.blockY, p.blockZ]
  const near = await toolValue(rt, 'block_query', {
    positions: [[feet[0], feet[1], feet[2]], [feet[0], feet[1] + 1, feet[2]]],
  })
  const sky = Math.max(0, ...((near?.blocks) || []).map((b) => Number(b.skyLight) || 0))
  if (sky > 0 && p.onGround) {
    out({
      ok: true, result: 'already_surface', sequence,
      meta: metaOf(instance, t0, { workspace: common.workspace, tool: 'surface-route' }),
    })
    return EXIT.OK
  }

  const scan = await toolValue(rt, 'scan_area', {
    center: feet, radius, shape: 'cube', filter: 'grass_block',
    includeAir: false, maxBlocks: 200,
  })
  const grass = (scan?.blocks || [])
    .map((b) => ({ pos: Array.isArray(b.pos) ? b.pos : b.value, id: b.id }))
    .filter((b) => b.pos && b.pos.length >= 3 && b.id === 'minecraft:grass_block')
  sequence.push({ step: 'scan_surface', radius, candidates: grass.length })

  const valid = []
  for (let i = 0; i < grass.length; i += 32) {
    const batch = grass.slice(i, i + 32)
    const q = await toolValue(rt, 'block_query', {
      positions: batch.map((g) => [g.pos[0], g.pos[1] + 1, g.pos[2]]),
    })
    const byKey = new Map(((q?.blocks) || []).map((b) => {
      const bp = Array.isArray(b.pos) ? b.pos : b.value
      return [bp ? bp.join(',') : '', b]
    }))
    for (const g of batch) {
      const [x, y, z] = g.pos
      const above = byKey.get([x, y + 1, z].join(','))
      if (!above || above.id !== 'minecraft:air') continue
      if ((Number(above.skyLight) || 0) <= 0) continue
      valid.push({ x, y, z, standY: y + 1, skyLight: above.skyLight })
    }
  }
  valid.sort((a, b) => {
    const da = (a.x - p.x) ** 2 + (a.standY - p.y) ** 2 + (a.z - p.z) ** 2
    const db = (b.x - p.x) ** 2 + (b.standY - p.y) ** 2 + (b.z - p.z) ** 2
    return da - db
  })
  if (!valid.length) {
    out({
      ok: false, error: 'no_open_air_surface',
      message: `no grass block with open sky and air above within ${radius} blocks`,
      sequence,
      meta: metaOf(instance, t0, { workspace: common.workspace, tool: 'surface-route' }),
    })
    return EXIT.TOOL
  }
  const target = valid[0]
  sequence.push({ step: 'select_target', target, alternatives: valid.slice(0, 5) })
  if (!execute) {
    out({
      ok: true, dryRun: true, target, sequence,
      meta: metaOf(instance, t0, { workspace: common.workspace, tool: 'surface-route' }),
    })
    return EXIT.OK
  }

  const base = {
    x: target.x, y: target.standY, z: target.z,
    range: 1, allowBreak: true, allowPlace: true, timeoutSeconds: pathTimeoutSec,
  }
  let jobId = toolJobId(await toolValue(rt, 'path_to', base))
  if (!jobId) throw new CliError('tool_failed', 'path_to returned no job', EXIT.TOOL)
  sequence.push({ step: 'path_to', jobId, force: false })
  let result = await waitToolJob(rt, jobId, pathTimeoutSec * 1000 + 10_000)
  sequence.push({ step: 'path_to_result', state: result.state, error: result.error || null, metrics: result.metrics || null })

  if (result.state !== 'done') {
    jobId = toolJobId(await toolValue(rt, 'path_to', {
      ...base, force: true, timeoutSeconds: Math.min(pathTimeoutSec, 120),
    }))
    if (!jobId) throw new CliError('tool_failed', 'force path_to returned no job', EXIT.TOOL)
    sequence.push({ step: 'path_to_retry_force', jobId, force: true })
    result = await waitToolJob(rt, jobId, pathTimeoutSec * 1000 + 10_000)
    sequence.push({ step: 'path_to_retry_result', state: result.state, error: result.error || null, metrics: result.metrics || null })
  }
  const end = await toolValue(rt, 'get_state', {})
  sequence.push({ step: 'verify', player: end?.player || null })
  out({
    ok: result.state === 'done',
    ...(result.state === 'done' ? {} : { error: result.error || 'surface_route_failed', message: result.message || null }),
    sequence,
    meta: metaOf(instance, t0, { workspace: common.workspace, tool: 'surface-route' }),
  })
  return result.state === 'done' ? EXIT.OK : EXIT.TOOL
}

async function cmdWatch (argv) {
  const interval = Math.max(0.2, Number(takeOption(argv, '--interval', { defaultValue: 1 })) || 1)
  const common = parseCommon(argv)
  const name = takeOption(argv, '--tool', { required: true })
  const args = parseJsonArg(takeOption(argv, '--args', { defaultValue: '{}' }))
  const { client, instance } = await resolveClient(common, argv)
  const rt = makeRuntime(common, client)
  await rt.init()
  for (;;) {
    const t0 = Date.now()
    const r = await rt.invoke(name, args, {})
    out({ ok: r.ok, ...(r.ok ? { result: r.value } : { error: r.error }), infoTxt: r.infoTxt, meta: metaOf(instance, t0, { workspace: common.workspace, tool: name }) })
    await sleep(interval * 1000)
  }
}

function usage () {
  return [
    'zff-mc <command>',
    '  status [--json] [--workspace W] [--state-dir D]',
    '  map-status [--json] [--instance ID] [--player NAME]',
    '  clients [--json] [--include-expired] [--instance ID] [--player NAME]',
    '  tool list [--json] [--full] [--manifest]',
    '  tool schema <name> [--json]',
    "  tool call <name> --args '<json>' | --args-file <path> [--timeout 30] [--instance ID]",
    '  surface-route [--execute] [--radius 64] [--timeout 180]',
    '  manual [--digest] [--section <name>] [--json]',
    '  version [--json]',
    '  watch --tool <name> [--args <json>] [--interval 1]',
  ].join('\n')
}

async function main () {
  const argv = process.argv.slice(2)
  if (!argv.length || argv[0] === 'help' || argv[0] === '--help' || argv[0] === '-h') {
    process.stderr.write(usage() + '\n')
    out({ ok: true, usage: usage() })
    return EXIT.OK
  }
  const cmd = argv[0]
  try {
    switch (cmd) {
      case 'status': return await cmdStatus(argv)
    case 'map-status': return await cmdMapStatus(argv)
      case 'clients': return await cmdClients(argv)
      case 'tool': return await cmdTool(argv)
      case 'surface-route':
      case 'surface_route':
      case 'surface': return await cmdSurfaceRoute(argv)
      case 'manual': return await cmdManual(argv)
      case 'version': return await cmdVersion(argv)
      case 'watch': return await cmdWatch(argv)
      default: throw new CliError('unknown_command', `unknown command: ${cmd}`, EXIT.ARGS)
    }
  } catch (e) {
    if (e instanceof CliError) return fail(e, { workspace: parseCommonSafe(argv).workspace })
    const code = codeOf(e)
    const exit = code === 'timeout' ? EXIT.TIMEOUT : ['not_loaded', 'not_connected', 'disconnected', 'no_permission'].includes(code) ? EXIT.CONNECTION : EXIT.ARGS
    return fail(new CliError(code, e && e.message ? e.message : String(e), exit), { workspace: parseCommonSafe(argv).workspace })
  }
}

function parseCommonSafe (argv) {
  try { return parseCommon(argv) } catch { return { workspace: process.cwd() } }
}

main().then((code) => process.exit(code)).catch((e) => {
  process.stderr.write('zff-mc fatal: ' + (e && e.stack ? e.stack : String(e)) + '\n')
  process.exit(EXIT.ARGS)
})
