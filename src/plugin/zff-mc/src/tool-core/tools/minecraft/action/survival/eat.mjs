/** eat — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { store, z, normalizeUse } = ctx
reg('eat', '吃东西（ISSUE-3）：选中→按住 useItem→保持到吃完→release→回读 food/数量。物品必须带 food 组件。', {
    slot: z.number().int().min(0).max(35).optional(),
    item: z.string().max(120).optional(),
    hand: z.enum(['main', 'off']).optional(),
    maxTicks: z.number().int().min(20).max(400).optional(),
  }, async (a) => normalizeUse(await store.rpc('eat', a, 20)))
}
