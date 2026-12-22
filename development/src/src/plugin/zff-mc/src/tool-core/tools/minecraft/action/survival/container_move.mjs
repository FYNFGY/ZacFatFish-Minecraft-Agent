/** container_move — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, emergency, inventory, z, t } = ctx
reg('container_move', '点击容器槽位并回读验证。mode=quick/take/put/split/move；fromSlot 是菜单槽索引。默认只回传变化槽（changed）与非空槽；光标持物时会先放回背包再 quick。容量不足时不移动；dryRun 只预检。', {
    fromSlot: z.number().int().min(0),
    toSlot: z.number().int().min(0).optional(),
    mode: z.enum(['quick', 'take', 'put', 'split', 'move']).optional(),
    count: z.number().int().min(1).max(64).optional(),
    dryRun: z.boolean().optional(),
    timeoutSeconds: t,
  }, async (a) => {
    let source = null;
    try {
      const menu = await store.rpc('container_read', { full: true }, 5);
      const slots = Array.isArray(menu?.slots) ? menu.slots : [];
      source = slots.find((s) => Number(s?.index ?? s?.menuSlot) === Number(a.fromSlot)) || null;
    } catch { /* container may not be open; Bridge will answer with a precise error */ }
    if (source && source.id && source.id !== 'minecraft:air' && Number(source.count) > 0) {
      const pre = await inventory.preflight(source.id, a.count || Number(source.count) || 1, 'container_move');
      if (!pre.ok) return pre;
      if (a.dryRun) return { ok: true, dryRun: true, preflight: pre.capacity, source: { id: source.id, count: source.count } };
    } else if (a.dryRun) {
      return { ok: true, dryRun: true, source: null, note: 'source slot is empty or not visible' };
    }
    const moved = await store.rpc('container_move', a, a.timeoutSeconds || 10);
    if (source && source.id && moved && moved.ok !== false) {
      const n = Number(a.count || moved.moved || source.count || 0);
      if (n > 0) emergency.noteInventory(`INVENTORY: +${source.id} x${n} (container_move)`);
    }
    return moved;
  })
}
