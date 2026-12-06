/** zff_chat_stats — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { hub } = ctx
reg('zff_chat_stats', '聊天中断诊断：unread/inflight 数量、cursor、Flag_User_Chat、规则与豁免表。不改任何状态。', {}, async () => ({
    ok: true,
    ...hub.stats(),
  }))
}
