/** use_item — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { store, z, normalizeUse } = ctx
reg('use_item', '通用「按住右键」（ISSUE-3）：弓/药水/盾/食物均可，超时强制松开。不要求 food 组件。', {
    slot: z.number().int().min(0).max(35).optional(),
    item: z.string().max(120).optional(),
    hand: z.enum(['main', 'off']).optional(),
    maxTicks: z.number().int().min(20).max(400).optional(),
  }, async (a) => normalizeUse(await store.rpc('use_item', a, 20)))
}
