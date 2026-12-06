/**
 * Semantic combat-job API.
 *
 * An AI player describes *what* it wants to do (face/shield/attack/retreat) and *when* to switch
 * state (shield_hit/target_attacking/distance_lt/...), instead of hard-coding a species routine.
 * The returned object is passed verbatim as `spec` to the `combat_job` tool.
 */

export const act = {
  face: () => ({ op: 'face' }),
  shield: () => ({ op: 'shield' }),
  unshield: () => ({ op: 'unshield' }),
  move: (opts = {}) => ({ op: 'move', ...opts }),
  retreat: (opts = {}) => ({ op: 'retreat', ...opts }),
  attack: (opts = {}) => ({ op: 'attack', ...opts }),
  shoot: (opts = {}) => ({ op: 'shoot', ...opts }),
  deflectPearl: (opts = {}) => ({ op: 'deflect_pearl', ...opts }),
  eat: (opts = {}) => ({ op: 'eat', ...opts }),
  wait: (ticks = 10) => ({ op: 'wait', ticks }),
  select: (weapon) => ({ op: 'select', weapon }),
};

export const ev = {
  shieldHit: (to) => transition('shield_hit', to),
  targetDead: (to) => transition('target_dead', to),
  targetAttacking: (to) => transition('target_attacking', to),
  actionDone: (to) => transition('action_done', to),
  distanceLt: (value, to) => transition('distance_lt', to, { value }),
  distanceGt: (value, to) => transition('distance_gt', to, { value }),
  healthLt: (value, to) => transition('health_lt', to, { value }),
  otherEnemiesLte: (value, to, radius = 6) => transition('other_enemies_lte', to, { value, radius }),
  ticksGte: (value, to) => transition('ticks_gte', to, { value }),
  shieldLte: (value, to) => transition('shield_lte', to, { value }),
};

/** One event transition; `args` are read by the interpreter from state.when. */
export function transition (event, to, args = {}) {
  return { event, to, args };
}

/**
 * @param {object} opts
 * @param {Array<object>} opts.actions semantic actions from `act`
 * @param {Array<object>} [opts.transitions] transitions from `ev`
 * @param {{ticks:number,to:string}} [opts.timeout]
 */
export function state ({ actions = [], transitions = [], timeout } = {}) {
  const on = {};
  const when = {};
  for (const t of transitions) {
    if (!t || !t.event || !t.to) continue;
    on[t.event] = t.to;
    if (t.args && Object.keys(t.args).length) when[t.event] = t.args;
  }
  const s = { actions };
  if (Object.keys(on).length) s.on = on;
  if (Object.keys(when).length) s.when = when;
  if (timeout) s.timeout = timeout;
  return s;
}

/**
 * Build a complete custom combat job spec.
 *
 * @param {object} opts
 * @param {Array<object>|object} [opts.target] `{mode:'nearest',radius,vertical}` or `{mode:'entity',entityId}`
 * @param {string} [opts.weapon]
 * @param {string} [opts.initial]
 * @param {object} opts.states map of state name -> state(...)
 */
export function combatJob ({ target, weapon = 'auto', initial = 'guard', states, timeoutSeconds = 120 } = {}) {
  if (!states || typeof states !== 'object') throw new Error('combatJob: states is required');
  if (!states[initial]) throw new Error(`combatJob: initial state missing: ${initial}`);
  return { target: normalizeTarget(target), weapon, initial, states, timeoutSeconds };
}

export function normalizeTarget (target) {
  if (!target) return { mode: 'nearest', radius: 16, vertical: 8 };
  if (typeof target === 'number') return { mode: 'entity', entityId: target, radius: 64 };
  if (target.entityId != null) return { mode: 'entity', radius: 64, ...target };
  return { mode: 'nearest', radius: 16, vertical: 8, ...target };
}

/** A reusable, species-agnostic shield-counter pattern. */
export function shieldCounterSpec ({
  target, weapon = 'auto', burst = 3, moveRange = 3.2, timeoutSeconds = 120,
} = {}) {
  return combatJob({
    target,
    weapon,
    initial: 'guard',
    timeoutSeconds,
    states: {
      guard: state({
        actions: [act.face(), act.shield()],
        transitions: [
          ev.targetDead('done'),
          ev.shieldHit('counter'),
          ev.ticksGte(40, 'counter'),
        ],
      }),
      counter: state({
        actions: [act.unshield(), act.face(), act.attack({ max: burst, range: moveRange })],
        transitions: [
          ev.targetDead('done'),
          ev.targetAttacking('recover'),
          ev.actionDone('guard'),
        ],
      }),
      recover: state({
        actions: [act.face(), act.shield()],
        transitions: [
          ev.targetDead('done'),
          ev.shieldHit('counter'),
          ev.ticksGte(20, 'guard'),
        ],
      }),
    },
  });
}

/** Run a spec through the bridge store. */
export async function runCombatJob (store, spec, { timeoutSeconds } = {}) {
  return store.rpc('combat_job', { spec, timeoutSeconds: timeoutSeconds ?? spec.timeoutSeconds ?? 120 },
    (timeoutSeconds ?? spec.timeoutSeconds ?? 120) + 10);
}
