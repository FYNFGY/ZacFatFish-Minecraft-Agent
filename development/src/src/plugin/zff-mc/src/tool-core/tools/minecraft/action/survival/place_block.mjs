/** place_block — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, coord } = ctx
reg('place_block', '异步放置方块到 (x,y,z)；可指定 face 或 item。立即返回 jobId。', {
    x: coord, y: coord, z: coord,
    face: z.enum(['up', 'down', 'north', 'south', 'east', 'west']).optional(),
    item: z.string().optional(),
    timeoutSeconds: z.number().int().min(1).max(600).optional(),
  }, async (a) => store.rpc('place_block', a, a.timeoutSeconds || 60))
}
