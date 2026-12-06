/** wake — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store } = ctx
reg('wake', '起床（ISSUE-2）：发 STOP_SLEEPING 并逐 tick 回读 isSleeping（最多 60 tick）。不在床上时返回 note，不报错。', {}, async () =>
    store.rpc('wake', {}, 12))
}
