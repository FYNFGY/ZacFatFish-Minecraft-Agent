/** save_world — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, t } = ctx
reg('save_world', '保存世界（发送 /save-all）。重启客户端前必须先调用，否则强制结束进程会丢失上次自动存档之后的进度（位置/方块）。', {
    timeoutSeconds: t,
  }, async (a) => store.rpc('save_world', a, a.timeoutSeconds || 15))
}
