/** zff_preempt — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, cr, z } = ctx
reg('zff_preempt', 'CR 抢占记录（§2.3）：把 preempted 事件写进 CR store，便于复盘"为什么这个任务没做完"。', {
    jobId: z.string().max(120).optional(),
    taskId: z.string().max(120).optional(),
    tool: z.string().max(80),
    reason: z.string().max(200).optional(),
  }, async (a) => {
    const evt = { by: 'cr', jobId: a.jobId || null, taskId: a.taskId || null, tool: a.tool, reason: a.reason || null, at: Date.now() };
    await cr.recordPreempted(evt);
    return { ok: true, preempted: evt };
  })
}
