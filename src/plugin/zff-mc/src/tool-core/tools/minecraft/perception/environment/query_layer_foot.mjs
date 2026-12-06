/** query_layer_foot — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { t, playerBlock, layerSnapshot } = ctx
reg('query_layer_foot', '读取玩家脚部高度（player.blockY）的 15x15x1 平面。', {
    timeoutSeconds: t,
  }, async () => {
    const p = await playerBlock();
    return layerSnapshot(p.y);
  })
}
