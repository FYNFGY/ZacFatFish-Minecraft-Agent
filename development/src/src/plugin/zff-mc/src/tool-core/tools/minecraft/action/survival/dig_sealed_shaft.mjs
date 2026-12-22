/** dig_sealed_shaft — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('dig_sealed_shaft', 'Ph5 P5-1：密封竖井——每挖一格就用圆石/泥土把头顶上方封住，海水/含水层不会灌进来；拒绝岩浆、拒绝下方有空洞。用于海底/水下作业。', {
    level: z.number().int().min(-64).max(320),
    timeoutSeconds: z.number().int().min(1).max(600).optional(),
  }, async (a) => store.rpc('dig_sealed_shaft', a, a.timeoutSeconds || 300))
}
