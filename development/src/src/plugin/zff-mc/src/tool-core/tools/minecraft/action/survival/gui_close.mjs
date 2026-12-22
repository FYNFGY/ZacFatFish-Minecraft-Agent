/** gui_close — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, t } = ctx
reg('gui_close', '关闭当前 GUI。', {
    timeoutSeconds: t,
  }, async (a) => store.rpc('gui_close', {}, a.timeoutSeconds || 3))
}
