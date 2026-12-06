/** combat_attack — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('combat_attack', '内建 AutoAim 的单目标战斗：近战按冷却攻击，远程用弓/弩/三叉戟蓄力后释放。只打 Enemy（除非 weapon=force）。', {
    entityId: z.number().int(),
    weapon: z.string().optional(),
    timeoutSeconds: z.number().int().min(2).max(60).optional(),
  }, async (a) => store.rpc('combat_attack', a, (a.timeoutSeconds || 20) + 5))
}
