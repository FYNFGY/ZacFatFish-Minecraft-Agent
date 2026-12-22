/** block_query — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t, optCoord } = ctx
reg('block_query', '读取指定方块的状态、碰撞箱和交互箱；positions 为 [x,y,z] 列表，最多 64 个。', {
    positions: z.array(z.array(z.number().int()).length(3)).max(64).optional(),
    x: optCoord, y: optCoord, z: optCoord,
    timeoutSeconds: t,
  }, async (a) => store.rpc('block_query', a, a.timeoutSeconds || 3))
}
