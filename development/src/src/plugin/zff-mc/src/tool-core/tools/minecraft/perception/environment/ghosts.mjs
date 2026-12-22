/** ghosts — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('ghosts', '幽灵方块/客户端-服务端不同步事件（position_jump / mined_revert / invisible_wall）。check=true 时现场检测卡在空气里的情况。', {
    limit: z.number().int().min(1).max(100).optional(),
    check: z.boolean().optional(),
  }, async (a) => store.rpc('ghosts', a, 5))
}
