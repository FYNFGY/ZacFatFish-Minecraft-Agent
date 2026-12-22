/** store_list — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, cr, z } = ctx
reg('store_list', '列出 CR store 的 key（可按前缀）；CR 自主整理用。', {
    store: z.literal('cr').optional(),
    prefix: z.string().max(200).optional(),
  }, async (a) => cr.list(a.prefix))
}
