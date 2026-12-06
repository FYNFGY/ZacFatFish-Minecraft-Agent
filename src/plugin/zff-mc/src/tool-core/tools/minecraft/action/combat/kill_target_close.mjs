/** kill_target_close — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('kill_target_close', '16 格内索敌并近战击杀；有盾牌时自动换到副手并在攻击间隙举盾。rangedFallback=true 时，目标在 16 格外但 64 格内且远程视线可达，会用背包里的弓/弩/三叉戟击杀。', {
    weapon: z.string().optional(),
    rangedFallback: z.boolean().optional(),
    timeoutSeconds: z.number().int().min(10).max(60).optional(),
  }, async (a) => store.rpc('kill_target_close', a, (a.timeoutSeconds || 60) + 10))
}
