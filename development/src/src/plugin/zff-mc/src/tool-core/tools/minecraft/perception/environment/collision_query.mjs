/** collision_query — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t, optCoord } = ctx
reg('collision_query', '读取指定方块的碰撞体积和交互体积 AABB 列表。', {
    positions: z.array(z.array(z.number().int()).length(3)).max(64).optional(),
    x: optCoord, y: optCoord, z: optCoord,
    timeoutSeconds: t,
  }, async (a) => store.rpc('collision_query', a, a.timeoutSeconds || 3))
}
