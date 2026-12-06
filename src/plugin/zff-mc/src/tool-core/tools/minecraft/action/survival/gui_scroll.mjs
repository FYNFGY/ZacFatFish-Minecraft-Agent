/** gui_scroll — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t, coord } = ctx
reg('gui_scroll', '在当前 Screen 的 GUI 坐标处滚动（自绘界面的兜底）。', {
    x: coord,
    y: coord,
    delta: z.number(),
    timeoutSeconds: t,
  }, async (a) => store.rpc('gui_scroll', { x: a.x, y: a.y, delta: a.delta }, a.timeoutSeconds || 3))
}
