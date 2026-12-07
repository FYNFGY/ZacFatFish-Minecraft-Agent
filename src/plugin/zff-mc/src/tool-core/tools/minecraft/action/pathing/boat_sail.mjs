/** boat_sail — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('boat_sail', '上船并驶向 (x,z)，到达 range 内自动下船。', {
    x: z.number(), z: z.number(),
    range: z.number().min(1).max(16).optional(),
    timeoutSeconds: z.number().int().min(1).max(60).optional(),
    force: z.boolean().optional(),
  }, async (a) => store.rpc('boat_sail', a, a.timeoutSeconds || 60))
}
