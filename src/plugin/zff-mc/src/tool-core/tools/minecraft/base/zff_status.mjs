/** zff_status — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, memory } = ctx
reg('zff_status', '服务端状态（来自 mod 的 SavedData）：dist、watchdog 配置、actorId、memory/todo 数量、rev、在线玩家。', {}, async () => store.rpc('zff_status', {}, 10))
}
