/** gui_set — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('gui_set', '设置当前 GUI 的 slider/editbox（按 index；slider 值 0..1）。', {
    index: z.number().int().min(0),
    value: z.number(),
    timeoutSeconds: t,
  }, async (a) => store.rpc('gui_set', { index: a.index, value: a.value }, a.timeoutSeconds || 3))
}
