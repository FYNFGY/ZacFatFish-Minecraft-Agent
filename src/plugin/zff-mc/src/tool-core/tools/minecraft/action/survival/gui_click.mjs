/** gui_click — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('gui_click', '点击当前 GUI 的 widget（按 gui_describe 的 index）。', {
    index: z.number().int().min(0),
    timeoutSeconds: t,
  }, async (a) => store.rpc('gui_click', { index: a.index }, a.timeoutSeconds || 3))
}
