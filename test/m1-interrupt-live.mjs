#!/usr/bin/env node
/**
 * Ph7 M1-3 真机：用合成事件验证 (a) wait_events 早退、(b) job_status 取消 job、(c) fall stop_all。
 * 需要客户端已在世界。事件直接 POST 到 daemon，模拟 mod 的 EventPush；mod 真事件另由命令方块测试。
 *   node test/m1-interrupt-live.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const DAEMON = 'http://127.0.0.1:57611';
const STATE = path.join(process.env.LOCALAPPDATA, 'state', 'headlessmc-mcp', 'instances');
const EVID = path.join('evidence', 'm1-interrupts-live.json');

function token() {
  for (const f of fs.readdirSync(STATE).filter((x) => x.endsWith('.json'))) {
    try {
      const inst = JSON.parse(fs.readFileSync(path.join(STATE, f), 'utf8'));
      if (inst.gameDir && /ph7-env/.test(inst.gameDir)) return inst.token;
    } catch { /* stale */ }
  }
  return null;
}
const TOKEN = token();
if (!TOKEN) { console.error('no ph7-env instance token'); process.exit(2); }

async function event(type, detail, data = {}) {
  const r = await fetch(`${DAEMON}/event`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ type, detail, data }),
  });
  return await r.json();
}
async function call(tool, args = {}, timeoutMs = 45000) {
  const t0 = Date.now();
  const r = await fetch(`${DAEMON}/call`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tool, args, timeoutMs }),
    signal: AbortSignal.timeout(timeoutMs + 15000),
  });
  const j = await r.json();
  return { ms: Date.now() - t0, json: j.json ?? j.text ?? null, ok: j.ok, error: j.error };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { at: new Date().toISOString(), cases: [] };
const add = (name, doc) => { out.cases.push({ name, ...doc }); console.log(name, JSON.stringify(doc).slice(0, 700)); };

const st = await call('get_state', {}, 10000);
if (!st.json?.player) { console.error('client not in world'); process.exit(3); }

// 先把旧事件读掉，否则 wait_events 会因为"已有事件"立刻返回，看起来像中断。
await call('wait_events', { timeoutSeconds: 0, limit: 100 }, 12000);
await sleep(6000); // 让上一次 damage 冷却结束

// (a) wait_events 早退
const pendingWait = call('wait_events', { timeoutSeconds: 20 }, 30000);
await sleep(1500);
const evA = await event('damage', 'live test: 4 damage', { amount: 4 });
const wait = await pendingWait;
add('wait_events_early_exit', { event: evA, ms: wait.ms, result: wait.json });

// (b) job_status cancels the job (walk_to is not exempt for hunger)
await sleep(500);
const start = await call('walk_to', { x: -200, z: -200, range: 2, timeoutSeconds: 60 }, 15000);
if (start.json?.jobId) {
  await sleep(700);
  const evB = await event('hunger', 'live test: job hunger', { food: 5 });
  const poll = await call('job_status', { jobId: start.json.jobId }, 15000);
  add('job_status_cancel', { jobId: start.json.jobId, event: evB, ms: poll.ms, result: poll.json });
} else {
  add('job_status_cancel', { skipped: true, start: start.json });
}

// (c) fall -> stop_all + cancel everything
await sleep(500);
const job2 = await call('walk_to', { x: 200, z: 200, range: 2, timeoutSeconds: 60 }, 15000);
await sleep(500);
const evC = await event('fall', 'live test: falling 12 blocks', { fallDistance: 12, y: 120 });
await sleep(1500);
// Read the engine BEFORE any MCP tool call: every tool call drains the flags (§6.4).
const evState = await (await fetch(`${DAEMON}/interrupts`)).json();
const jobs = await call('jobs_list', {}, 10000);
add('fall_stop_all', { jobId: job2.json?.jobId ?? null, event: evC, jobs: jobs.json, pending: evState.pending, jobsCleared: jobs.json?.cleared });

fs.mkdirSync('evidence', { recursive: true });
fs.writeFileSync(EVID, JSON.stringify(out, null, 2), 'utf8');
const waitOk = out.cases.find((c) => c.name === 'wait_events_early_exit')?.result?.error === 'interrupted';
const jobOk = out.cases.find((c) => c.name === 'job_status_cancel')?.result?.error === 'interrupted';
const fallOk = (out.cases.find((c) => c.name === 'fall_stop_all')?.pending || []).some((p) => p.type === 'fall');
const pass = waitOk && jobOk && fallOk;
console.log({ waitOk, jobOk, fallOk });
console.log(pass ? `PASS -> ${EVID}` : `FAIL -> ${EVID}`);
process.exit(pass ? 0 : 1);
