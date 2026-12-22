/** path_cancel — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('path_cancel', '取消 path_to 任务并立即停止 Baritone。', {
    jobId: z.string().min(1),
  }, async (a) => store.rpc('path_cancel', a, 10))
}
