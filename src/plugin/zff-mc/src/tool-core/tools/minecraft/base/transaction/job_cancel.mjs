/** job_cancel — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('job_cancel', '取消任意异步任务；若已终止则返回当前状态。', {
    jobId: z.string().min(1),
  }, async (a) => store.cancel(a.jobId))
}
