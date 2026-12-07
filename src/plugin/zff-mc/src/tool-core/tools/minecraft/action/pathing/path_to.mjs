/** path_to — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, coord } = ctx
reg('path_to', '异步 Baritone 寻路到 (x,y,z)；range>0 时使用 GoalNear。立即返回 jobId；用 path_status/path_cancel。', {
    x: coord, y: coord, z: coord,
    range: z.number().int().min(0).max(64).optional(),
    allowBreak: z.boolean().optional(),
    allowPlace: z.boolean().optional(),
    timeoutSeconds: z.number().int().min(1).max(60).optional(),
    force: z.boolean().optional(),
  }, async (a) => store.rpc('path_to', a, a.timeoutSeconds || 60))
}
