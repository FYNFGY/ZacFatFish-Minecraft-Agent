/** path_open — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, coord } = ctx
reg('path_open', '带开门寻路的 path_to：走到目标点的同时自动打开挡住路线的门/栅栏门/活板门（村庄农田场景）。', {
    x: coord, y: coord, z: coord,
    range: z.number().int().min(0).max(64).optional(),
    timeoutSeconds: z.number().int().min(1).max(60).optional(),
    force: z.boolean().optional(),
  }, async (a) => store.rpc('path_open', a, a.timeoutSeconds || 60))
}
