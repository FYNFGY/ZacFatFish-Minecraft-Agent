/** use_block — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t, coord } = ctx
reg('use_block', '右键使用门/按钮/拉杆等方块；返回使用前后的方块状态。mode=block|item_on|use_item（营火/烘干架用 item_on）；sneak=true 蹲下右键（ISSUE-11/13）。', {
    x: coord, y: coord, z: coord,
    face: z.enum(['up', 'down', 'north', 'south', 'east', 'west']).optional(),
    mode: z.enum(['block', 'item_on', 'use_item']).optional(),
    hand: z.enum(['main', 'empty']).optional(),
    sneak: z.boolean().optional(),
    timeoutSeconds: t,
  }, async (a) => store.rpc('use_block', a, a.timeoutSeconds || 5))
}
