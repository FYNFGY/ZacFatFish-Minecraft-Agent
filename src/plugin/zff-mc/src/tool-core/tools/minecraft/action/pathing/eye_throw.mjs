/** eye_throw — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, t } = ctx
reg('eye_throw', '末影之眼协议（P1-7）：投一颗眼，前 4 tick 抓到投射物，追踪到落点并报方位角；掉落的眼会走回去捡起来。一次只投一颗，禁止原地连投。', {
    timeoutSeconds: t,
  }, async (a) => store.rpc('eye_throw', a, a.timeoutSeconds || 60))
}
