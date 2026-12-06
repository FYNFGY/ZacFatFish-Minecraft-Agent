/** schematicannon_status — standalone tool; direct bridge calls only / create specific. */
export default function register (reg, ctx) {
  const { store, z, t, coord } = ctx
reg('schematicannon_status', '读取 Create 大炮的状态、燃料、蓝图槽、打印进度和锚点。', {
    x: coord, y: coord, z: coord,
    timeoutSeconds: t,
  }, async (a) => store.rpc('schematicannon_status', { x: a.x, y: a.y, z: a.z }, a.timeoutSeconds || 4))
}
