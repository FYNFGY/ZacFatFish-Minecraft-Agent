/** read_book — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('read_book', '读手上的书写成书/书与笔（ISSUE-15）：返回 title/author/pages 纯文本。不是书 → unsupported。', {
    slot: z.number().int().min(0).max(35).optional(),
    hand: z.enum(['main', 'off']).optional(),
  }, async (a) => store.rpc('read_book', a, 8))
}
