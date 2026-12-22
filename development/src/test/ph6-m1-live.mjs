#!/usr/bin/env node
/**
 * Ph6 M0 + M1 live acceptance, with two real clients on the local dedicated server.
 *
 * What it proves (and writes into `evidence/`):
 *   M0: the local stack works — a client is in the world, `get_state` + `scan_surface` answer,
 *       `env_read` shows the mod-side sampler is alive, and the version negotiation says
 *       `backend=server` for a matching server half.
 *   M1: a player line that matches the rule (`^鱼`) interrupts a *blocked* tool call within ~2 s
 *       (the server slices `wait_events` into 2 s pieces and checks the flag between them), the
 *       blocking job is NOT cancelled, `chat_turn` returns the line and clears the flag, and a
 *       `chat_turn {drain:false}` send does not clear it.
 *
 * Requirements:
 *   - dedicated server on 127.0.0.1:25565, MCP server on 57610, daemon on 57611, ingest on 57612;
 *   - client A  (the AI)     gameDir = D:\mc\client-test  (pinned through mc_attach)
 *   - client B  (the player) gameDir = D:\mc\client-test2 (only used to type in chat)
 *
 * Usage: node test/ph6-m1-live.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DAEMON = process.env.DAEMON_URL || 'http://127.0.0.1:57611';
const WORKSPACE = process.env.MC_WORKSPACE || 'D:\\mc\\ZFF MC Agent Development\\development\\src';
const AI_DIR = process.env.PH6_AI_GAMEDIR || 'D:\\mc\\client-test';
const PLAYER_DIR = process.env.PH6_PLAYER_GAMEDIR || 'D:\\mc\\client-test2';
const RULE_LINE = process.env.PH6_RULE_LINE || '鱼，回来吃饭';
const INTERRUPT_BUDGET_MS = Number(process.env.PH6_INTERRUPT_BUDGET_MS || 2500);

const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`);
}

function instancesDir() {
  if (process.env.MC_STATE_DIR) return path.resolve(process.env.MC_STATE_DIR, 'instances');
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(local, 'state', 'headlessmc-mcp', 'instances');
}

function readInstances() {
  const dir = instancesDir();
  const out = [];
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return out; }
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const file = path.join(dir, name);
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      const age = Date.now() - (raw.heartbeatAt || 0);
      out.push({ ...raw, file, age });
    } catch { /* half-written */ }
  }
  return out;
}

function pickByGameDir(dir) {
  const all = readInstances().filter((i) => i.age < 30_000);
  const norm = (p) => (p || '').replace(/[\\/]+$/, '').toLowerCase();
  return all.find((i) => norm(i.gameDir) === norm(dir)) || null;
}

async function bridgeCall(inst, tool, args = {}, timeoutSeconds = 10) {
  const res = await fetch(`http://127.0.0.1:${inst.port}/rpc`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${inst.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ tool, args, timeoutSeconds }),
    signal: AbortSignal.timeout((timeoutSeconds + 8) * 1000),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  return { status: res.status, json };
}

async function daemonCall(tool, args = {}, timeoutMs = 60_000) {
  const t0 = Date.now();
  const res = await fetch(`${DAEMON}/call`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tool, args, timeoutMs }),
    signal: AbortSignal.timeout(timeoutMs + 15_000),
  });
  const body = await res.json();
  return { ...body, elapsedMs: Date.now() - t0 };
}

async function internalState() {
  const token = fs.readFileSync(path.join(WORKSPACE, 'runtime', 'mcp-internal-token'), 'utf8').trim();
  const res = await fetch('http://127.0.0.1:57612/internal/state', { headers: { 'x-zff-internal': token } });
  return res.json();
}

const main = async () => {
  // ---------------------------------------------------------------- M0: both clients in the world
  const ai = pickByGameDir(AI_DIR);
  const other = pickByGameDir(PLAYER_DIR);
  check('client A (AI) is registered and in a world', !!ai, ai && { port: ai.port, protocol: ai.protocol });
  check('client B (player) is registered and in a world', !!other, other && { port: other.port });
  if (!ai || !other) throw new Error('both clients must be joined before this test');

  // Pin the MCP server to the AI client: with two clients open, discovery would otherwise follow the
  // newest heartbeat and the agent would start driving the player's client.
  const attach = await daemonCall('mc_attach', { instanceFile: ai.file }, 20_000);
  check('mc_attach pins the AI client for the MCP server', attach.json && attach.json.ok, attach.json && attach.json.instance && attach.json.instance.gameDir);

  const state = await daemonCall('get_state', { compact: true }, 20_000);
  const player = state.json && state.json.player;
  check('get_state returns the AI player', !!player && player.name === 'DSHDeepSeek', player && { name: player.name, x: player.x, y: player.y, z: player.z, hp: player.health, sleeping: player.sleeping });

  const scan = await daemonCall('scan_surface', { radius: 8 }, 30_000);
  check('scan_surface answers', !!(scan.json && !scan.json.error), scan.json && { blocks: Array.isArray(scan.json.surface) ? scan.json.surface.length : undefined, doors: Array.isArray(scan.json.doors) ? scan.json.doors.length : scan.json.doors });

  const env = await daemonCall('env_read', {}, 20_000);
  check('env_read returns the mod-side sampler', !!(env.json && env.json.pos), env.json && { pos: env.json.pos, hp: env.json.hp, air: env.json.air, staleMs: env.json.staleMs, job: env.json.job, alerts: env.json.alerts && env.json.alerts.length });

  const info = await daemonCall('bridge_info', {}, 15_000);
  check('bridge_info says backend=server (protocol negotiated)',
    !!(info.json && (info.json.backendLabel === 'server' || (info.json.backend && info.json.backend.backend === 'server'))),
    info.json && { version: info.json.version, protocol: info.json.protocol, backend: info.json.backendLabel, serverVersion: info.json.backend && info.json.backend.serverVersion, serverProtocol: info.json.backend && info.json.backend.serverProtocol, serverId: info.json.backend && info.json.backend.serverId });

  const modStore = await daemonCall('store_get', { store: 'mod', section: 'chat' }, 15_000);
  check('the mod store is readable from the MCP side',
    !!(modStore.json && (modStore.json.ok || Array.isArray(modStore.json.value))),
    modStore.json && { file: modStore.json.file, ageMs: modStore.json.ageMs, chat: Array.isArray(modStore.json.value) ? modStore.json.value.length : undefined });

  // ---------------------------------------------------------------- M1: chat interrupt
  // Clean slate: drain anything that arrived while the clients were loading, and swallow the events of
  // their joining, so the blocking call below really blocks instead of returning instantly.
  await daemonCall('chat_turn', { drain: true }, 20_000);
  for (let i = 0; i < 3; i++) {
    const drainEvents = await daemonCall('wait_events', { timeoutSeconds: 0 }, 20_000);
    if (!drainEvents.json || !Array.isArray(drainEvents.json.events) || drainEvents.json.events.length === 0) break;
  }
  const before = await internalState();
  check('Flag_User_Chat is clear before the test', before.flagUserChat === false, { flag: before.flagUserChat, unread: before.unread });

  // Start a long blocking call. It must be interrupted by a chat line, not by its own timeout.
  const waitSeconds = 30;
  const waitPromise = daemonCall('wait_events', { timeoutSeconds: waitSeconds }, (waitSeconds + 30) * 1000);
  const startedAt = Date.now();

  // The player says the line 2.5 s later, through its own client (the mod pushes it immediately).
  await sleep(2_500);
  const speakAt = Date.now();
  const said = await bridgeCall(other, 'chat', { message: RULE_LINE }, 8);
  check('client B managed to send the line', !!(said.json && (said.json.sent || said.json.ok !== false)), said.json && { sent: said.json.sent, text: said.json.text });

  const interrupted = await waitPromise;
  const interruptLatency = Date.now() - speakAt;
  check('the blocking wait_events returned user_chat_pending',
    !!(interrupted.json && interrupted.json.error === 'user_chat_pending'),
    interrupted.json && { error: interrupted.json.error, partial: interrupted.json.partial, slices: interrupted.json.slices, elapsedMs: interrupted.elapsedMs });
  check(`it was interrupted within ${INTERRUPT_BUDGET_MS} ms of the line`,
    interruptLatency <= INTERRUPT_BUDGET_MS,
    { interruptLatencyMs: interruptLatency, budgetMs: INTERRUPT_BUDGET_MS });
  check('the guard did not cancel the underlying job (it returned partial, not a failure)',
    !!(interrupted.json && interrupted.json.partial === true && interrupted.json.note));

  // The push (mod -> daemon -> ingest) is asynchronous: wait for the flag instead of racing it.
  let flagged = await internalState();
  for (let i = 0; i < 20 && flagged.flagUserChat !== true; i++) {
    await sleep(100);
    flagged = await internalState();
  }
  check('Flag_User_Chat is set after the line', flagged.flagUserChat === true, { flag: flagged.flagUserChat, unread: flagged.unread });

  const blocked = await daemonCall('get_state', { compact: true }, 15_000);
  check('a non-chat_turn tool is refused while the flag is set',
    !!(blocked.json && blocked.json.error === 'user_chat_pending'), blocked.json && blocked.json.error);

  const sendOnly = await daemonCall('chat_turn', { message: '（M1 测试）只发不听', drain: false }, 20_000);
  check('chat_turn{drain:false} sends but keeps the flag',
    !!(sendOnly.json && sendOnly.json.drained === false && sendOnly.json.flagUserChat === true),
    sendOnly.json && { sent: sendOnly.json.sent, drained: sendOnly.json.drained, flag: sendOnly.json.flagUserChat });

  const drained = await daemonCall('chat_turn', {}, 20_000);
  const received = (drained.json && drained.json.received) || [];
  check('chat_turn returns the player line',
    received.some((m) => String(m.text).includes('鱼，回来吃饭')),
    received.map((m) => ({ seq: m.seq, sender: m.sender, text: m.text, mustReply: m.mustReply })));
  check('chat_turn clears the flag (drain)', !!(drained.json && drained.json.flagUserChat === false), { flag: drained.json && drained.json.flagUserChat });
  check('the sent message is recorded in CR store chat.sent', (() => {
    try {
      const store = JSON.parse(fs.readFileSync(path.join(WORKSPACE, '.zff', 'cr-store.json'), 'utf8'));
      const sent = store.entries && store.entries['chat.sent'];
      return !!(sent && Array.isArray(sent.value) && sent.value.some((x) => String(x.text).includes('只发不听')));
    } catch { return false; }
  })());

  const after = await daemonCall('get_state', { compact: true }, 20_000);
  check('tools work again after the drain', !!(after.json && after.json.player), after.json && after.json.player && after.json.player.name);

  const finalState = await internalState();
  check('hub state is clean at the end', finalState.flagUserChat === false, { flag: finalState.flagUserChat, unread: finalState.unread, inflight: finalState.inflight });

  // ---------------------------------------------------------------- write the evidence
  const failed = results.filter((r) => !r.ok);
  const stamp = new Date().toISOString();
  const dir = path.join(WORKSPACE, 'evidence');
  fs.mkdirSync(dir, { recursive: true });
  const base = {
    at: stamp,
    server: '127.0.0.1:25565',
    clients: { ai: { gameDir: AI_DIR, port: ai.port }, player: { gameDir: PLAYER_DIR, port: other.port } },
    mod: { version: info.json && info.json.version, protocol: info.json && info.json.protocol, backend: info.json && info.json.backend },
    passed: results.length - failed.length,
    failed: failed.length,
    checks: results,
  };
  fs.writeFileSync(path.join(dir, 'ph6-m0-m1-live.json'), JSON.stringify({ id: 'ph6-m0-m1-live', ...base }, null, 2), 'utf8');
  fs.writeFileSync(path.join(dir, 'ph6-m0-local-stack.json'), JSON.stringify({
    id: 'ph6-m0-local-stack',
    at: stamp,
    state: player,
    scan: scan.json && { surface: Array.isArray(scan.json.surface) ? scan.json.surface.length : null, doors: scan.json.doors },
    env: env.json && { pos: env.json.pos, hp: env.json.hp, air: env.json.air, staleMs: env.json.staleMs },
    backend: info.json && info.json.backend,
  }, null, 2), 'utf8');
  fs.writeFileSync(path.join(dir, 'ph6-m1-chat-interrupt-live.json'), JSON.stringify({
    id: 'ph6-m1-chat-interrupt-live',
    at: stamp,
    rule: '^鱼',
    line: RULE_LINE,
    interruptLatencyMs: interruptLatency,
    budgetMs: INTERRUPT_BUDGET_MS,
    waitEvents: interrupted.json,
    checks: results.filter((r) => /wait_events|interrupted|flag|chat_turn|refused/.test(r.name)),
  }, null, 2), 'utf8');

  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
};

main().catch((e) => {
  console.error('live test crashed:', e && e.stack ? e.stack : e);
  process.exit(2);
});
