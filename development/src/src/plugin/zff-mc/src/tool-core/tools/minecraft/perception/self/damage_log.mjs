/** damage_log — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('damage_log', '最近的受伤记录（默认 10 条，含原因、伤害量、前后血量、位置）。', {
    limit: z.number().int().min(1).max(40).optional(),
  }, async (a) => store.rpc('damage_log', a, 3))
}
