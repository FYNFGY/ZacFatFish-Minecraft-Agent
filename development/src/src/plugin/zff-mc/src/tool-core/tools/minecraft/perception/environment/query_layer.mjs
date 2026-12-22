/** query_layer — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { t, coord, layerSnapshot } = ctx
reg('query_layer', '以玩家为中心读取 xOz 平面 15x15x1 的全部方块；y 为绝对方块高度。', {
    y: coord,
    timeoutSeconds: t,
  }, async (a) => layerSnapshot(a.y))
}
