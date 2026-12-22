/** read_sign — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, optCoord } = ctx
reg('read_sign', '读告示牌正反两面 4 行文字（ISSUE-15）。', {
    x: optCoord, y: optCoord, z: optCoord,
    pos: z.array(z.number().int()).length(3).optional(),
  }, async (a) => store.rpc('read_sign', a, 8))
}
