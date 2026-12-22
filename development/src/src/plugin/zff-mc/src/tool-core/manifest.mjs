/**
 * ZFF MC / tool-core/manifest.mjs —— 工具面的可生成 manifest。
 *
 * The registry remains the single implementation source. This module adds the metadata that
 * docs/CLI/parity need without duplicating handlers: aliases, deprecation, async/job shape,
 * tier and implementation status.
 */
export const MANIFEST_VERSION = 1;

/** Old name -> canonical name. The canonical name remains callable. */
export const ALIASES = {
  entity_query: 'query_entities',
  query: 'query_entities',
};

/** Old names that should still work but must be documented as compatibility aliases. */
export const DEPRECATED = {
  entity_query: 'use query_entities',
  query: 'use query_entities',
};

const ASYNC = new Set([
  'mine_block', 'dig_shaft', 'dig_sealed_shaft', 'dig_tunnel', 'branch_mine', 'path_to',
  'path_open', 'path_open_ex', 'path_cancel', 'walk_dir', 'craft', 'fish', 'loot_chest',
  'collect_drops', 'collect_item', 'container_move', 'trade_select', 'place_block', 'place_boat',
  'boat_sail', 'tower', 'mlg_water', 'combat_attack', 'combat_job', 'combat_auto', 'kill_target_close',
  'kill_target_far', 'escape', 'track_entity', 'wait_events',
]);

const TIER = {
  perception: new Set([
    'get_state', 'env_read', 'inventory_slots', 'hotbar', 'query_entities', 'query', 'entity_query',
    'query_env_info', 'query_event', 'block_query', 'collision_query', 'scan_area', 'scan_surface',
    'scan_connected', 'query_layer', 'query_layer_foot', 'light_map', 'reachable_synthese',
    'jobs_list', 'job_status', 'path_status', 'damage_log', 'query_xaero_map', 'bridge_info',
    'ghosts', 'combat_status', 'bow_probe', 'item_info', 'read_book', 'read_sign',
  ]),
  transaction: new Set([
    'craft', 'container_move', 'trade_select', 'inventory_swap', 'collect_item', 'collect_drops',
    'loot_chest', 'schematicannon_load', 'schematicannon_print', 'schematic_download',
  ]),
};

export function inferTier (name) {
  if (TIER.perception.has(name)) return 'perception';
  if (TIER.transaction.has(name)) return 'transaction';
  return 'action';
}

export function buildManifest (tools, { version = 'unknown' } = {}) {
  const entries = tools.map((t) => {
    const name = String(t.name);
    return {
      name,
      description: t.description || '',
      status: 'implemented',
      tier: inferTier(name),
      async: ASYNC.has(name),
      aliases: Object.entries(ALIASES).filter(([, canon]) => canon === name).map(([alias]) => alias),
      deprecated: DEPRECATED[name] ? { aliasOf: ALIASES[name], reason: DEPRECATED[name] } : null,
      schema: t.schema || null,
    };
  });
  return {
    manifestVersion: MANIFEST_VERSION,
    runtimeVersion: version,
    toolCount: entries.length,
    aliases: ALIASES,
    deprecated: DEPRECATED,
    tools: entries,
  };
}

export function resolveToolName (name, manifest = null) {
  const n = String(name || '');
  const aliases = manifest?.aliases || ALIASES;
  return aliases[n] || n;
}
