/** path_open_ex — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t, coord } = ctx
reg('path_open_ex', 'path_open 的显式版（ISSUE-5）：默认只开门/栅栏门/活板门；openContainers:true 恢复“顺手开箱”。返回 jobId。', {
    x: coord, y: coord, z: coord,
    range: z.number().int().min(0).max(64).optional(),
    openContainers: z.boolean().optional(),
    timeoutSeconds: z.number().int().min(1).max(60).optional(),
    force: z.boolean().optional(),
  }, async (a) => store.rpc('path_open_ex', a, 3))
}
