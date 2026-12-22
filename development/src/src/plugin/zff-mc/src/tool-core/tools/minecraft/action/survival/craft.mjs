/** craft — standalone tool; direct bridge calls only / jei specific. */
export default function register (reg, ctx) {
  const { store, inventory, z, t } = ctx
reg('craft', '一键合成：默认用配方书放置（3x3 自动找附近工作台），配方没解锁时自动改用 JEI 式逐格放料；manual 可强制走 JEI 式。容量不足时入口立即失败，不消耗材料；dryRun 只预检。', {
    item: z.string(),
    count: z.number().int().min(1).max(64).optional(),
    table: z.array(z.number().int()).length(3).optional(),
    manual: z.boolean().optional(),
    dryRun: z.boolean().optional(),
    timeoutSeconds: t,
  }, async (a) => {
    const pre = await inventory.preflight(a.item, a.count || 1, 'craft');
    if (!pre.ok) return pre;
    if (a.dryRun) return { ok: true, dryRun: true, preflight: pre.capacity };
    return store.rpc('craft', a, 3);
  })
}
