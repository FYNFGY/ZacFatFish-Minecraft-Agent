/** self_protect — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('self_protect', '开启/关闭自卫：被非玩家敌对生物伤害时中断其他 job，并反击/举盾/逃跑。', {
    enabled: z.boolean(),
    timeoutSeconds: t,
  }, async (a) => store.rpc('self_protect', { enabled: a.enabled }, a.timeoutSeconds || 3))
}
