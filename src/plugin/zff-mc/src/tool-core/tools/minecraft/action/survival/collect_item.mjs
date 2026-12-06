/** collect_item — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, inventory, z } = ctx
reg('collect_item', '只拾取指定 item id 的掉落物：先同步检查背包容量与目标是否存在；满包/无目标立即返回，不移动、不建 job。count 可选（默认范围内全部），执行中满包停止并返回 partial。', {
    item_id: z.string().min(1),
    radius: z.number().min(1).max(16).optional(),
    count: z.number().int().min(1).max(2304).optional(),
    timeoutSeconds: z.number().int().min(1).max(60).optional(),
  }, async (a) => {
    const raw = String(a.item_id || '').trim();
    const item = raw.includes(':') ? raw : `minecraft:${raw}`;
    const radius = Math.max(1, Math.min(16, Number(a.radius) || 8));
    const count = a.count == null ? null : Math.max(1, Math.min(2304, Math.trunc(Number(a.count))));
    const pre = await inventory.preflight(item, 1, 'collect_item');
    const found = await inventory.findItems(radius, item);
    const reasons = [];
    if (!pre.ok) reasons.push('inventory_full');
    if (found.total <= 0) reasons.push('item_not_found_in_range');
    if (reasons.length) {
      return {
        ok: false,
        error: 'precondition_failed',
        reason: reasons[0],
        reasons,
        detail: {
          item,
          count: count ?? 1,
          radius,
          freeSlots: pre.capacity?.freeSlots ?? null,
          neededSlots: pre.capacity?.neededSlots ?? null,
          stackCapacity: pre.capacity?.matchingPartialCapacity ?? null,
          usedSlots: pre.capacity?.usedSlots ?? null,
          maxStackSize: pre.capacity?.maxStackSize ?? null,
          checked: found.scanned,
          found: found.total,
        },
      };
    }
    const job = await store.rpc('collect_item', {
      item_id: item,
      radius,
      ...(count == null ? {} : { count }),
      timeoutSeconds: a.timeoutSeconds || 30,
    }, (a.timeoutSeconds || 30) + 5);
    return {
      ...job,
      item,
      radius,
      requested: count ?? found.total,
      foundInRange: found.total,
      capacity: {
        freeSlots: pre.capacity?.freeSlots ?? null,
        matchingPartialCapacity: pre.capacity?.matchingPartialCapacity ?? null,
        maxStackSize: pre.capacity?.maxStackSize ?? null,
      },
    };
  })
}
