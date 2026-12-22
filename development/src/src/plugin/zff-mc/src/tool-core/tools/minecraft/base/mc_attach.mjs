/** mc_attach — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { store, z, sanitizeInstance } = ctx
reg('mc_attach', '手动按实例文件或 port+tokenFile 附加客户端；不会接受内联 token。', {
    instanceFile: z.string().optional(),
    port: z.number().int().min(1).max(65535).optional(),
    tokenFile: z.string().optional(),
  }, async (a) => {
    const probed = await store.attach(a);
    return { ok: true, info: { ...probed.info, port: probed.port }, instance: sanitizeInstance(probed, probed._file) };
  })
}
