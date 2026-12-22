/** torch_at — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t, coord } = ctx
reg('torch_at', '在 (x,y,z) 放一支火把（自动找相邻实心方块吸附），需要快捷栏有火把。', {
    x: coord, y: coord, z: coord,
    timeoutSeconds: t,
  }, async (a) => store.rpc('torch_at', a, a.timeoutSeconds || 5))
}
