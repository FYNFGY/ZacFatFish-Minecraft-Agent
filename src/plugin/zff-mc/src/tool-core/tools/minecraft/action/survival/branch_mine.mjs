/** branch_mine — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('branch_mine', '鱼骨挖矿：主巷 1x2 + 每 spacing 格一条支巷（挖完退回主巷），自动插火把、探水/岩浆。', {
    corridorLength: z.number().int().min(4).max(256).optional(),
    spacing: z.number().int().min(2).max(8).optional(),
    branchLength: z.number().int().min(2).max(128).optional(),
    branches: z.number().int().min(0).max(64).optional(),
    yaw: z.number().optional(),
    side: z.enum(['left', 'right']).optional(),
    maxBlocks: z.number().int().min(8).max(20000).optional(),
    force: z.boolean().optional(),
    timeoutSeconds: z.number().int().min(1).max(1200).optional(),
  }, async (a) => store.rpc('branch_mine', a, a.timeoutSeconds || 900))
}
