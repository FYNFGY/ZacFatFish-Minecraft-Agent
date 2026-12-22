/** local_terrain — five 9x9 ASCII layers around the player's feet. */
export default function register (reg, ctx) {
  const { store, t } = ctx
  reg('local_terrain', '三维局部地形：以玩家脚下方块为 ~0，返回 ~2/~1/~0/~-1/~-2 五层 9x9 ASCII。空格=空气，+=可穿过非完整方块，~=不流动流体，8 箭头=流体水平流向，.=向上流，x=向下流，*=实体方块。', {
    timeoutSeconds: t,
  }, async () => store.rpc('local_terrain', {}, t || 3))
}
