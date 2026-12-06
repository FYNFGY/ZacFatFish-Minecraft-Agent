/** path_status — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { store, z, enrichPathFailure } = ctx
reg('path_status', '查询 path_to 任务状态；包含 distanceLeft/currentGoal/etaTicks；失败时附 layerFoot（query_layer_foot 结果）。', {
    jobId: z.string().min(1),
  }, async (a) => enrichPathFailure(await store.rpc('path_status', a, 5)))
}
