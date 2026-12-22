/** create_scroll — standalone tool; direct bridge calls only / create specific. */
export default function register (reg, ctx) {
  const { store, z, t, coord } = ctx
reg('create_scroll', '直接设置 Create ScrollValueBehaviour 的值（如转速控制器），不需要打开 GUI。', {
    x: coord, y: coord, z: coord,
    value: z.number().int(),
    timeoutSeconds: t,
  }, async (a) => store.rpc('create_scroll', a, a.timeoutSeconds || 3))
}
