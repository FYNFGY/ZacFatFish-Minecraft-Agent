/** mlg_water — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('mlg_water', 'MLG 落地水：从边缘走出去，在离地 3 格内把水放在脚下，落地后报告下落高度。需要快捷栏有水桶。', {
    yaw: z.number().optional(),
    maxTicks: z.number().int().min(20).max(60).optional(),
    timeoutSeconds: z.number().int().min(1).max(60).optional(),
  }, async (a) => store.rpc('mlg_water', a, a.timeoutSeconds || 30))
}
