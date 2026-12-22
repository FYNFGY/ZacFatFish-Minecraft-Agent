/** chat_history — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('chat_history', '只读最近聊天记录。', {
    limit: z.number().int().min(1).max(200).optional(),
    timeoutSeconds: t,
  }, async (a) => store.rpc('chat_history', a, a.timeoutSeconds || 2))
}
