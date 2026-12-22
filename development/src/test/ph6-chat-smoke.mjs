#!/usr/bin/env node
/**
 * Ph6 M1 — offline smoke test for the chat interrupt pipeline (§2.8).
 *
 * This drives the *real* services (daemon on 57611, MCP server on 57610, ingest on 57612) but fakes the
 * client: the events are pushed exactly the way the mod pushes them. It proves, without a game running:
 *
 *   1. a `鱼…` line sets Flag_User_Chat and lands in the unread queue,
 *   2. while the flag is set, every non-`chat_turn` tool returns the neutral `user_chat_pending` error
 *      (and is not forwarded to the bridge),
 *   3. `chat_turn` (drain) returns the message and clears the flag,
 *   4. `chat_turn {drain:false}` must NOT clear the flag,
 *   5. the rule file is hot-reloaded (changing the matcher changes the behaviour without a restart),
 *   6. `exemptTools` are not interrupted.
 *
 * Usage: node test/ph6-chat-smoke.mjs [--daemon http://127.0.0.1:57611]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DAEMON = process.env.DAEMON_URL || 'http://127.0.0.1:57611';
const WORKSPACE = process.env.MC_WORKSPACE || 'D:\\mc\\ZFF MC Agent Development\\development\\src';
const INTERNAL = process.env.MC_INTERNAL_URL || 'http://127.0.0.1:57612';

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? '  ' + JSON.stringify(detail) : ''}`);
}

function instancesDir() {
  if (process.env.MC_STATE_DIR) return path.resolve(process.env.MC_STATE_DIR, 'instances');
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(local, 'state', 'headlessmc-mcp', 'instances');
}

function anyLiveToken() {
  const dir = instancesDir();
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.json')) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      if (raw && raw.token) return { token: raw.token, file: name, heartbeatAt: raw.heartbeatAt };
    } catch { /* skip */ }
  }
  return null;
}

async function push(events, token) {
  const res = await fetch(`${DAEMON}/chat_event`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ events }),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function call(tool, args = {}, timeoutMs = 20000) {
  const res = await fetch(`${DAEMON}/call`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tool, args, timeoutMs }),
  });
  const body = await res.json();
  return body;
}

async function state() {
  const res = await fetch(`${INTERNAL}/internal/state`, {
    headers: { 'x-zff-internal': fs.readFileSync(path.join(WORKSPACE, 'runtime', 'mcp-internal-token'), 'utf8').trim() },
  });
  return res.json();
}

async function setRules(rules) {
  const file = path.join(WORKSPACE, 'runtime', 'zff-chat-rules.json');
  fs.writeFileSync(file, JSON.stringify(rules, null, 2), 'utf8');
  // The hub reloads on mtime change at the next ingest; poke it so the test does not depend on timing.
  const token = fs.readFileSync(path.join(WORKSPACE, 'runtime', 'mcp-internal-token'), 'utf8').trim();
  await fetch(`${INTERNAL}/internal/rules`, { method: 'POST', headers: { 'x-zff-internal': token } });
}

const main = async () => {
  const live = anyLiveToken();
  if (!live) throw new Error(`no instance token in ${instancesDir()}`);
  console.log(`# using the bearer token of ${live.file}`);
  const token = live.token;

  const original = JSON.parse(fs.readFileSync(path.join(WORKSPACE, 'runtime', 'zff-chat-rules.json'), 'utf8'));
  await setRules({ ...original, enabled: true, matcher: '^鱼', exemptTools: [], mustReplyKeywords: ['鱼'] });

  // 0. drain first so leftover state from a previous run does not confuse the assertions.
  await call('chat_turn', { drain: true });

  // 1. a matching line sets the flag and the queue
  const pushed = await push([{ type: 'chat', sender: 'SmokeTester', text: '鱼，回来吃饭', time: Date.now() }], token);
  check('mod push accepted by the daemon', pushed.status === 200 && pushed.body && pushed.body.ok, pushed.body);
  const s1 = await state();
  check('Flag_User_Chat set after a matching line', s1.flagUserChat === true, { flag: s1.flagUserChat, unread: s1.unread });
  check('message is in the unread queue', s1.unread >= 1, { unread: s1.unread });

  // 2. every non-chat_turn tool is rejected with the neutral error
  const blocked = await call('get_state', { compact: true });
  check('get_state is refused while the flag is set', blocked.json && blocked.json.error === 'user_chat_pending', blocked.json);
  const blockedEnv = await call('env_read', {});
  check('env_read is refused as well', blockedEnv.json && blockedEnv.json.error === 'user_chat_pending');
  const blockedWait = await call('wait_events', { timeoutSeconds: 1 });
  check('wait_events is refused as well', blockedWait.json && blockedWait.json.error === 'user_chat_pending');

  // 3. a pure send must not clear the flag
  const sendOnly = await call('chat_turn', { message: '（测试）只发不听', drain: false });
  check('chat_turn{drain:false} keeps the flag', sendOnly.json && sendOnly.json.flagUserChat === true, { flag: sendOnly.json && sendOnly.json.flagUserChat });
  const s2 = await state();
  check('flag still set after a pure send', s2.flagUserChat === true);

  // 4. drain reads the message and clears the flag
  const drained = await call('chat_turn', {});
  const received = (drained.json && drained.json.received) || [];
  check('chat_turn returns the player line', received.some((m) => m.text === '鱼，回来吃饭'), received);
  check('chat_turn reports flagUserChat=false', drained.json && drained.json.flagUserChat === false, { flag: drained.json && drained.json.flagUserChat });
  check('the line is marked mustReply', received.some((m) => m.mustReply === true));
  const s3 = await state();
  check('Flag_User_Chat cleared in the hub', s3.flagUserChat === false, { flag: s3.flagUserChat });
  const flagFile = JSON.parse(fs.readFileSync(path.join(WORKSPACE, 'runtime', 'zff-chat-flag.json'), 'utf8'));
  check('the plugin-visible flag file says false', flagFile.flagUserChat === false, flagFile);

  // 5. tools are usable again
  const after = await call('get_state', { compact: true });
  check('get_state works again after the drain', !(after.json && after.json.error === 'user_chat_pending'), after.json && after.json.code);

  // 6. self lines never set the flag
  const selfPush = await push([{ type: 'chat', sender: 'DSHDeepSeek', text: '鱼，我自己说的', self: true, time: Date.now() }], token);
  const s4 = await state();
  check('a self line does not set the flag', s4.flagUserChat === false, { push: selfPush.status, flag: s4.flagUserChat });

  // 7. hot reload: a different matcher changes the behaviour without a restart
  await setRules({ ...original, enabled: true, matcher: '^鲸', exemptTools: [], mustReplyKeywords: ['鱼'] });
  await push([{ type: 'chat', sender: 'SmokeTester', text: '鱼，现在不该触发', time: Date.now() }], token);
  const s5 = await state();
  check('old matcher no longer fires after the hot reload', s5.flagUserChat === false, { matcher: s5.rules && s5.rules.matcher });
  await push([{ type: 'chat', sender: 'SmokeTester', text: '鲸鱼娘在吗', time: Date.now() }], token);
  const s6 = await state();
  check('new matcher fires', s6.flagUserChat === true);
  await call('chat_turn', {});

  // 8. exemptTools are not interrupted
  await setRules({ ...original, enabled: true, matcher: '^鱼', exemptTools: ['get_state'], mustReplyKeywords: ['鱼'] });
  await push([{ type: 'chat', sender: 'SmokeTester', text: '鱼，豁免测试', time: Date.now() }], token);
  const exempt = await call('get_state', { compact: true });
  check('an exempt tool still runs while the flag is set', !(exempt.json && exempt.json.error === 'user_chat_pending'), exempt.json && exempt.json.code);
  const notExempt = await call('env_read', {});
  check('a non-exempt tool is still refused', notExempt.json && notExempt.json.error === 'user_chat_pending');
  await call('chat_turn', {});

  // restore the rules the plugin ships
  await setRules(original);

  const failed = results.filter((r) => !r.ok);
  const evidence = {
    id: 'ph6-m1-chat-interrupt-offline',
    at: new Date().toISOString(),
    daemon: DAEMON,
    workspace: WORKSPACE,
    passed: results.length - failed.length,
    failed: failed.length,
    checks: results,
  };
  const dir = path.join(WORKSPACE, 'evidence');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'ph6-m1-chat-interrupt-offline.json'), JSON.stringify(evidence, null, 2), 'utf8');
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
};

main().catch((e) => {
  console.error('smoke test crashed:', e && e.stack ? e.stack : e);
  process.exit(2);
});
