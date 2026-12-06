#!/usr/bin/env node
/**
 * Ph7 M1-3：中断引擎单测（纯 Node，不需要游戏）。
 *   node test/zff-interrupts.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { InterruptManager, DEFAULT_CONFIG } from '../src/plugin/zff-mc/src/tool-core/lib/interrupts.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-interrupts-'));
let pass = 0;
const ok = (name, fn) => {
  try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { console.error(`  ✗ ${name}: ${e.message}`); throw e; }
};

const mgr = new InterruptManager({ workspace: root, log: () => {} });

ok('creates the default config file', () => {
  const file = path.join(root, 'runtime', 'zff-interrupts.json');
  assert.ok(fs.existsSync(file));
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(cfg.priority, DEFAULT_CONFIG.priority);
});

ok('damage fires, then respects the 5 s cooldown', () => {
  assert.equal(mgr.ingest({ type: 'damage', detail: 'hit' }).accepted, true);
  const second = mgr.ingest({ type: 'damage', detail: 'hit again' });
  assert.equal(second.accepted, false);
  assert.equal(second.reason, 'cooldown');
});

ok('priority returns fall before hunger', () => {
  mgr.ingest({ type: 'hunger', detail: 'food 4' });
  mgr.ingest({ type: 'fall', detail: 'falling' });
  const call = mgr.beginCall('mine_block');
  assert.equal(call.interrupt.type, 'fall');
  assert.equal(call.cleared.length, 3);
});

ok('beginCall clears every pending flag and lists them', () => {
  assert.equal(mgr.stats().pending.length, 0);
  assert.equal(mgr.beginCall('get_state').cleared.length, 0);
});

ok('neverInterrupt sends the flag as cleared but does not interrupt', () => {
  mgr.lastFired.clear();
  mgr.ingest({ type: 'chat', detail: 'fish!' });
  const call = mgr.beginCall('chat_turn');
  assert.equal(call.interrupt, null);
  assert.equal(call.cleared.length, 1);
  assert.equal(call.cleared[0].type, 'chat');
});

ok('peek + take are used by the long-job early exit', () => {
  mgr.lastFired.clear();
  mgr.ingest({ type: 'damage', detail: 'creeper' });
  assert.equal(mgr.peek('collect_drops').type, 'damage');
  assert.equal(mgr.peek('walk_to'), null, 'walk_to is neverInterrupt for damage');
  const taken = mgr.take('collect_drops');
  assert.equal(taken.type, 'damage');
  assert.equal(mgr.peek('collect_drops'), null);
});

ok('minor falls (a normal 3-block step) are ignored', () => {
  mgr.lastFired.clear();
  const r = mgr.ingest({ type: 'fall', detail: 'small step', data: { fallDistance: 2.7 } });
  assert.equal(r.accepted, false);
  assert.equal(r.reason, 'minor_fall');
  assert.equal(mgr.peek('mine_block'), null);
});

ok('fall runs the stop-all callback', () => {
  let fired = 0;
  const m = new InterruptManager({ workspace: fs.mkdtempSync(path.join(os.tmpdir(), 'zff-fall-')), log: () => {}, onFall: () => { fired++; } });
  m.ingest({ type: 'fall', detail: 'y=120' });
  assert.equal(fired, 1);
});

ok('unknown event types are ignored', () => {
  const r = mgr.ingest({ type: 'nope', detail: 'x' });
  assert.equal(r.accepted, false);
  assert.equal(r.reason, 'unknown_type');
});

ok('hot-reloads a config change', () => {
  const file = path.join(root, 'runtime', 'zff-interrupts.json');
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  cfg.cooldowns.damage = 0;
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
  mgr.lastFired.clear();
  assert.equal(mgr.ingest({ type: 'damage', detail: 'a' }).accepted, true);
  assert.equal(mgr.ingest({ type: 'damage', detail: 'b' }).accepted, true);
});

console.log(`zff-interrupts: ${pass} groups passed`);
