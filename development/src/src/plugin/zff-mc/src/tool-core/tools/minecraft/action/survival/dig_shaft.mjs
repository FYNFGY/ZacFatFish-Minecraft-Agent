/** dig_shaft — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('dig_shaft', '安全向下挖：mode=stair（默认 45° 阶梯）或 shaft（1x2 竖井）；先探水/岩浆，拒绝 1x1 直下。', {
    level: z.number().int().min(-64).max(320),
    mode: z.enum(['stair', 'shaft', 'up', 'down']).optional(),
    yaw: z.number().optional(),
    maxBlocks: z.number().int().min(8).max(20000).optional(),
    timeoutSeconds: z.number().int().min(1).max(1200).optional(),
    force: z.boolean().optional(),
  }, async (a) => store.rpc('dig_shaft', a, a.timeoutSeconds || 900))
}
