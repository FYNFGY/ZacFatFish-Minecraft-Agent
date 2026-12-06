/** item_info — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('item_info', '读手持/指定槽的完整 components（ISSUE-15），书面会展开成纯文本 pages。', {
    slot: z.number().int().min(0).max(35).optional(),
    hand: z.enum(['main', 'off']).optional(),
  }, async (a) => store.rpc('item_info', a, 8))
}
