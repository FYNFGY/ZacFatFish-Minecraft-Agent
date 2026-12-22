/** cancel_active — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store } = ctx
reg('cancel_active', 'P1-11：取消由插件启动且仍在运行的所有 job（用户中断/关闭会话时服务端也会自动调用）。', {}, async () => store.cancelActiveJobs('manual cancel_active'))
}
