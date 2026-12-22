/** container_close — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, t } = ctx
reg('container_close', '关闭当前容器菜单。', {
    timeoutSeconds: t,
  }, async (a) => store.rpc('container_close', a, a.timeoutSeconds || 10))
}
