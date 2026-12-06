/** chat_turn — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { store, hub, cr, z, sleep, sanitizeChatText, codeOf } = ctx
reg('chat_turn', '说完再听：发送（可选）+ 读取未读聊天。只有 CR 调用；message 可为字符串或数组（≤5 条，逐条回复）；drain=false 只发不听且不清除 Flag_User_Chat。', {
    message: z.union([z.string().max(256), z.array(z.string().max(256)).max(5)]).optional(),
    drain: z.boolean().optional(),
    ack: z.number().int().optional(),
    gapMs: z.number().int().min(0).max(1000).optional(),
  }, async (a) => {
    const gapMs = a.gapMs == null ? 250 : a.gapMs;
    const texts = a.message == null ? [] : Array.isArray(a.message) ? a.message : [a.message];
    const sent = [];
    const failed = [];
    const duplicate = [];
    for (let i = 0; i < texts.length; i++) {
      const text = sanitizeChatText(texts[i]);
      if (!text) continue;
      // P7-19: the same text within 2 s is almost always the agent calling chat + chat_turn, or
      // repeating the array; drop it instead of spamming the player.
      if (hub.recentlySent(text)) { duplicate.push(text); continue; }
      if (i > 0 && gapMs > 0) await sleep(gapMs);
      try {
        await store.rpc('chat', { message: text }, 5);
        const [rec] = hub.recordSent([{ text, delivered: true }]);
        sent.push(rec);
      } catch (e) {
        const [rec] = hub.recordSent([{ text, delivered: false }]);
        sent.push(rec);
        failed.push({ text, error: codeOf(e), message: e && e.message ? e.message : String(e) });
      }
    }
    if (sent.length) await cr.appendSent(sent);
    if (a.drain === false) {
      // §2.8.5: a pure send never clears the flag, and it does not consume the queue either.
      return {
        sent,
        failed,
        duplicate,
        received: [],
        self: hub.self.slice(-20),
        mustReply: [],
        cursor: hub.cursor,
        flagUserChat: hub.flagUserChat,
        drained: false,
      };
    }
    hub.clearFlag('chat_turn');
    const drained = hub.drain({ ack: a.ack, replying: sent.length > 0 });
    return { sent, failed, duplicate, ...drained, drained: true };
  })
}
