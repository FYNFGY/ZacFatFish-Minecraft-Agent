/** watch_damage — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('watch_damage', '等待下一次生命值下降，返回伤害量、原因（fall / mob:<type> / fire / drown / starve 等）和位置。', {
    timeoutSeconds: z.number().int().min(1).max(600).optional(),
  }, async (a) => store.rpc('watch_damage', a, 3))
}
