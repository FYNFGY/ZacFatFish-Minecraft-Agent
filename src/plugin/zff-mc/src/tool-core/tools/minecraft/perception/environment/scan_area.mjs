/** scan_area — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t, optCoord } = ctx
reg('scan_area', '【调试/X-ray，勿用于游戏决策】按球/立方体暴力扫描方块（能看穿墙）。正常探索请用 scan_connected。radius 1..32；返回 truncated/bytes。', {
    center: z.array(z.number().int()).length(3).optional(),
    x: optCoord, y: optCoord, z: optCoord,
    radius: z.number().int().min(1).max(32).optional(),
    shape: z.enum(['sphere', 'cube']).optional(),
    filter: z.string().optional(),
    includeAir: z.boolean().optional(),
    includeEntities: z.boolean().optional(),
    includeProperties: z.boolean().optional(),
    includeCollision: z.boolean().optional(),
    xray: z.boolean().optional(),
    maxBlocks: z.number().int().min(1).max(6000).optional(),
    timeoutSeconds: t,
  }, async (a) => store.rpc('scan_area', a, a.timeoutSeconds || 3))
}
