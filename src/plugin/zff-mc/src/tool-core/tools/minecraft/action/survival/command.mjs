/** command — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { store, z, t, sanitizeChatText, canRunCommand } = ctx
reg('command', '发送服务器命令（可带或不带前导斜杠）。返回 known 表示命令是否在当前客户端命令树中。', {
    command: z.string().min(1).max(256),
    timeoutSeconds: t,
  }, async (a) => {
    const command = sanitizeChatText(a.command, { command: true }).replace(/^\/+/, '');
    // Same silent policy as chat: an all-illegal command becomes a no-op.
    if (!command) return { ok: true, sent: false, infoTxt: [] };
    const policy = canRunCommand(command);
    if (!policy.ok) return { ok: false, error: policy.error, message: policy.message };
    return store.rpc('command', { ...a, command }, a.timeoutSeconds || 2);
  })
}
