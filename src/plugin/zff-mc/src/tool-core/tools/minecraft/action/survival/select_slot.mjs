/** select_slot — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('select_slot', '选择快捷栏槽位（0-8），切换手持物品。', {
    slot: z.number().int().min(0).max(8),
  }, async (a) => store.rpc('select_slot', a, 5))
}
