/** resync — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, t } = ctx
reg('resync', '强制清理客户端状态：关界面、取消所有 job、停 Baritone，并返回最新背包快照（真正的服务端同步需要重登）。', {
    timeoutSeconds: t,
  }, async (a) => store.rpc('resync', a, a.timeoutSeconds || 10))
}
