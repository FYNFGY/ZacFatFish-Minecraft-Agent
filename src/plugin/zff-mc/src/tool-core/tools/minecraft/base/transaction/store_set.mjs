/** store_set — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, cr, z } = ctx
reg('store_set', '写 CR store（只有 cr 可写；同名 key 与 mod store 互不相干）。', {
    store: z.literal('cr').optional(),
    key: z.string().min(1).max(200),
    value: z.any(),
    tags: z.array(z.string().max(40)).max(20).optional(),
  }, async (a) => {
    const entry = await cr.set(a.key, a.value === undefined ? null : a.value, a.tags);
    return { ok: true, store: 'cr', entry };
  })
}
