/** walk_to — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('walk_to', '短距离直线行走：朝 (x,z) 移动、自动跳 1 格台阶、无进展立即报 no_progress。', {
    x: z.number(), z: z.number(),
    range: z.number().min(0.5).max(16).optional(),
    maxTicks: z.number().int().min(10).max(1200).optional(),
    allowBreak: z.boolean().optional(),
    timeoutSeconds: z.number().int().min(1).max(60).optional(),
    force: z.boolean().optional(),
  }, async (a) => store.rpc('walk_to', a, a.timeoutSeconds || 60))
}
