/** kill_target_far — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('kill_target_far', '64 格内索敌，自动用弓/弩/三叉戟瞄准并射击直到击杀；返回 health/armor/attacks/hits/outcome。', {
    weapon: z.string().optional(),
    aimOffset: z.number().optional(),
    timeoutSeconds: z.number().int().min(10).max(60).optional(),
  }, async (a) => store.rpc('kill_target_far', a, (a.timeoutSeconds || 60) + 10))
}
