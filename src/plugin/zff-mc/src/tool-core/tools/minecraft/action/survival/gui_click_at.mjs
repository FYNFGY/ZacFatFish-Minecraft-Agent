/** gui_click_at — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, t, coord } = ctx
reg('gui_click_at', '按 GUI 缩放坐标点击当前 Screen（自绘界面的兜底）。', {
    x: coord,
    y: coord,
    timeoutSeconds: t,
  }, async (a) => store.rpc('gui_click_at', { x: a.x, y: a.y }, a.timeoutSeconds || 3))
}
