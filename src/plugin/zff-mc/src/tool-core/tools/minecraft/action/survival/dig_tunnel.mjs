/** dig_tunnel — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('dig_tunnel', '实心岩石隧道 A->B（P2-1）：沿直线挖 1 宽 2 高走廊，每 8 格插火把，逐块验证（无幽灵方块），可自动沿隧道走回起点。from/to 为 [x,y,z]，坡度超过 45° 会拒绝。', {
    from: z.array(z.number().int()).length(3),
    to: z.array(z.number().int()).length(3),
    maxBlocks: z.number().int().min(8).max(20000).optional(),
    torches: z.boolean().optional(),
    returnTrip: z.boolean().optional(),
    timeoutSeconds: z.number().int().min(1).max(3600).optional(),
    force: z.boolean().optional(),
  }, async (a) => store.rpc('dig_tunnel', a, a.timeoutSeconds || 1800))
}
