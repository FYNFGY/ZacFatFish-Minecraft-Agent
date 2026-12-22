/** store_delete — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, cr, z } = ctx
reg('store_delete', '删除 CR store 的一个 key。', {
    store: z.literal('cr').optional(),
    key: z.string().min(1).max(200),
  }, async (a) => ({ ok: true, store: 'cr', ...(await cr.delete(a.key)) }))
}
