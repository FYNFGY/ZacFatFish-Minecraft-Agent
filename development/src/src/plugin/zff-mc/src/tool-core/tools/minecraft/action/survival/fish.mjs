/** fish — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, inventory, z } = ctx
reg('fish', '只抛一次鱼竿：找水、抛竿、等咬钩、收竿；不会自动连钓。timeoutSeconds 为等待咬钩时间。满包时入口立即失败，不抛竿。', {
    timeoutSeconds: z.number().int().min(10).max(180).optional(),
    dryRun: z.boolean().optional(),
  }, async (a) => {
    const pre = await inventory.preflightFish('fish');
    if (!pre.ok) return pre;
    if (a.dryRun) return { ok: true, dryRun: true, preflight: pre.capacity };
    return store.rpc('fish', a, (a.timeoutSeconds || 90) + 10);
  })
}
