/** gui_describe — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, t } = ctx
reg('gui_describe', '读取当前 GUI 的 Screen/widgets/menu；widget index 用于 gui_click/gui_set。', {
    timeoutSeconds: t,
  }, async (a) => store.rpc('gui_describe', {}, a.timeoutSeconds || 3))
}
