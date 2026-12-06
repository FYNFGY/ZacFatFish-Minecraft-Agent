/** screenshot_gui — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store } = ctx
reg('screenshot_gui', '含 GUI 覆盖层的截图（ISSUE-15）：先 flush GUI 再抓主渲染目标；文件名带 -gui。', {}, async () =>
    store.rpc('screenshot_gui', {}, 10))
}
