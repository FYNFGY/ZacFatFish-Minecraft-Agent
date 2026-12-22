/** container_open — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t, coord } = ctx
reg('container_open', '右键打开方块容器，并回读菜单与槽位。同步，默认 10 秒。', {    x: coord, y: coord, z: coord,
    face: z.enum(['up', 'down', 'north', 'south', 'east', 'west']).optional(),
    timeoutSeconds: t,
  }, async (a) => store.rpc('container_open', a, a.timeoutSeconds || 10))
}
