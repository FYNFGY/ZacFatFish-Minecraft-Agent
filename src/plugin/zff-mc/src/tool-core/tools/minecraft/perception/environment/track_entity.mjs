/** track_entity — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('track_entity', '追踪玩家/生物/掉落物：按 entityId 或 type/name/item 选目标，默认 16 格内解析（radius 可设 1–64），采样轨迹并返回 dx/dy/dz、yaw、distance；最长 60s。', {
    entityId: z.number().int().optional(),
    type: z.string().optional(),
    name: z.string().optional(),
    item: z.string().optional(),
    radius: z.number().min(1).max(64).optional(),
    ticks: z.number().int().min(2).max(1200).optional(),
    timeoutSeconds: z.number().int().min(1).max(60).optional(),
  }, async (a) => store.rpc('track_entity', a, a.timeoutSeconds || 30))
}
