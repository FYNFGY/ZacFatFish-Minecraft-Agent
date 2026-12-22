/** light_map — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('light_map', '扫描脚下可行走区域的光照：返回 darkCells 数量、最暗方块光、黑暗格子列表。', {
    center: z.array(z.number().int()).length(3).optional(),
    y: z.number().int().optional(),
    radius: z.number().int().min(1).max(32).optional(),
    timeoutSeconds: t,
  }, async (a) => store.rpc('light_map', a, a.timeoutSeconds || 5))
}
