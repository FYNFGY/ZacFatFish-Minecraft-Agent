/** trade_select — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, emergency, inventory, z, t } = ctx
reg('trade_select', '选择并执行第 index 个村民交易，times 为次数；返回 uses 前后对比。满包时入口立即失败，不点交易；dryRun 只预检。', {
    index: z.number().int().min(0),
    times: z.number().int().min(1).max(16).optional(),
    dryRun: z.boolean().optional(),
    timeoutSeconds: t,
  }, async (a) => {
    const pre = await inventory.preflightAny('trade_select');
    if (!pre.ok) return pre;
    if (a.dryRun) return { ok: true, dryRun: true, preflight: pre.capacity };
    const traded = await store.rpc('trade_select', a, a.timeoutSeconds || 10);
    if (traded && Number(traded.tradesExecuted) > 0) {
      emergency.noteInventory(`INVENTORY: trade x${traded.tradesExecuted} (${traded.beforeUses ?? '?'}→${traded.afterUses ?? '?'} uses)`);
    }
    return traded;
  })
}
