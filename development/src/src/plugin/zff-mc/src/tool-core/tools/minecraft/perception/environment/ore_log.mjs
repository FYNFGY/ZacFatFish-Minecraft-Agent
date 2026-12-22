/** ore_log — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('ore_log', '矿石探针流：每次挖掉一个方块都会探测它的 6 个邻居，这里返回最近发现的矿石坐标。', {
    limit: z.number().int().min(1).max(100).optional(),
  }, async (a) => store.rpc('ore_log', a, 5))
}
