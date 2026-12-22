/** stop_all — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('stop_all', '全局停止：取消所有 job、停 Baritone、清空调度器、关闭界面。收到“停”先调它。', {
    reason: z.string().max(120).optional(),
    timeoutSeconds: t,
  }, async (a) => {
    const viaPlugin = await store.cancelActiveJobs('stop_all').catch(() => null);
    const stopped = await store.rpc('stop_all', a, a.timeoutSeconds || 5);
    return viaPlugin && viaPlugin.cancelled ? { ...stopped, cancelledViaPlugin: viaPlugin.cancelled } : stopped;
  })
}
