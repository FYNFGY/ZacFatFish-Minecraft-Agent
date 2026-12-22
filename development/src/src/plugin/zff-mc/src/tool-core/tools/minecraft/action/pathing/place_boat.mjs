/** place_boat — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t, coord } = ctx
reg('place_boat', '在指定的水面方块上放下船，返回船实体 id（等实体真正生成后再返回）。', {
    x: coord, y: coord, z: coord,
    item: z.string().optional(),
    timeoutSeconds: t,
  }, async (a) => {
    const placed = await store.rpc('place_boat', a, a.timeoutSeconds || 5);
    if (!placed || placed.entityId >= 0) return placed;
    // The boat entity is spawned one tick after the use packet; the bridge answers immediately, so
    // poll a few times here (each round trip is a tick or more) instead of returning entityId -1.
    for (let i = 0; i < 8; i++) {
      await new Promise((r) => setTimeout(r, 120));
      let q = null;
      try { q = await store.rpc('entity_query', { radius: 8, type: 'boat' }, 5); } catch { /* retry */ }
      const e = ((q && q.entities) || []).find((x) => String(x.type || '').includes('boat'));
      if (e) {
        const { note, ...rest } = placed;
        return { ...rest, entityId: e.id, entity: e, resolvedMs: (i + 1) * 120, note: 'entity resolved by polling entity_query' };
      }
    }
    return placed;
  })
}
