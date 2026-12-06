/** drop_junk — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('drop_junk', '[DEPRECATED since Ph4: use delete_item (server-synced, verified)] 背包满时丢弃垃圾方块（泥土/砂砾/安山岩等），直到有 target 个空位。', {
    target: z.number().int().min(1).max(20).optional(),
  }, async (a) => store.rpc('drop_junk', a, 5))
}
