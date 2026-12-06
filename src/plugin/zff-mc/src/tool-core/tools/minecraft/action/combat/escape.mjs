/** escape — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('escape', '敌对生物超过阈值时逃跑，直到 20x20 范围安全；返回 health/armor/outcome。', {
    threshold: z.number().int().min(1).max(30).optional(),
    timeoutSeconds: z.number().int().min(10).max(60).optional(),
  }, async (a) => store.rpc('escape', a, (a.timeoutSeconds || 60) + 10))
}
