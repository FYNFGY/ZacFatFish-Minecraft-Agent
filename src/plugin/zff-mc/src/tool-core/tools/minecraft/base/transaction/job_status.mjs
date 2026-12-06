/** job_status — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { store, emergency, z, state, enrichPathFailure } = ctx
reg('job_status', '查询任意异步任务的完整状态：state/progress/metrics/reason/error/result；寻路失败时附 layerFoot。', {
    jobId: z.string().min(1),
  }, async (a) => {
    const job = await enrichPathFailure(await store.job(a.jobId));
    emergency.noteJobInventory(job);
    return job;
  })
}
