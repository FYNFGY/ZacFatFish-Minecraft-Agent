/** create_probe — standalone tool; direct bridge calls only / create specific. */
export default function register (reg, ctx) {
  const { store, z, t, coord } = ctx
reg('create_probe', '读取 Create 方块实体：转速控制器 ScrollValueBehaviour，以及置物台/机械手/Deployer 当前持有的物品。', {
    x: coord, y: coord, z: coord,
    timeoutSeconds: t,
  }, async (a) => store.rpc('create_probe', a, a.timeoutSeconds || 3))
}
