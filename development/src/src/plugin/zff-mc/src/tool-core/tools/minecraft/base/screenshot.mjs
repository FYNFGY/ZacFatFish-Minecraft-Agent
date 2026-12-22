/** screenshot — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { store, z, t, fsp, path } = ctx
reg('screenshot', '在渲染线程抓取真实画面，返回 PNG 路径；inline=true 时同时返回图片内容（供视觉模型）。', {
    inline: z.boolean().optional(),
    timeoutSeconds: t,
  }, async (a) => {
    const shot = await store.rpc('screenshot', {}, a.timeoutSeconds || 5);
    if (!a.inline) return shot;
    try {
      const data = await fsp.readFile(shot.path);
      return {
        __bridgeContent: true,
        content: [
          { type: 'text', text: JSON.stringify({ ok: true, ...shot }) },
          { type: 'image', data: data.toString('base64'), mimeType: 'image/png' },
        ],
      };
    } catch (e) {
      return { ...shot, inlineError: e.message };
    }
  })
}
