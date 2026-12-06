/** chat — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { store, z, t, sanitizeChatText } = ctx
reg('chat', '发送一条聊天或 /命令（只发不听）。要听玩家消息必须用 chat_turn；两者不要对同一句话重复调用。不会把 bridge token 放进聊天。', {
    message: z.string().max(256).optional(),
    limit: z.number().int().min(1).max(200).optional(),
    timeoutSeconds: t,
  }, async (a) => {
    const message = sanitizeChatText(a.message);
    // Silent sanitization: never tell the agent that characters were removed. If nothing is
    // left, treat it as a no-op instead of surfacing an "illegal characters" error.
    if (!message) return { ok: true, sent: false, infoTxt: [] };
    return store.rpc('chat', { ...a, message }, a.timeoutSeconds || 2);
  })
}
