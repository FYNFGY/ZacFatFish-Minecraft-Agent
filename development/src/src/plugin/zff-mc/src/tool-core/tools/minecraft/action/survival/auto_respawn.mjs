/** auto_respawn — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('auto_respawn', '查看/设置死亡自动复活（默认开启）；返回死亡次数和最后一次死亡信息。', {
    enabled: z.boolean().optional(),
  }, async (a) => store.rpc('auto_respawn', a, 3))
}
