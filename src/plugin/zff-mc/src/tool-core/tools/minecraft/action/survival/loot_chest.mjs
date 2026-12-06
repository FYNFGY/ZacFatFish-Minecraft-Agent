/** loot_chest — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, inventory, z, t, coord } = ctx
reg('loot_chest', '打开一个箱子/容器，把前 27 个槽的整叠物品全部 shift-click 拿走后关闭，返回拿到的物品列表。满包时入口立即失败，不打开容器；dryRun 只预检。', {
    x: coord, y: coord, z: coord,
    dryRun: z.boolean().optional(),
    timeoutSeconds: t,
  }, async (a) => {
    const pre = await inventory.preflightAny('loot_chest');
    if (!pre.ok) return pre;
    if (a.dryRun) return { ok: true, dryRun: true, preflight: pre.capacity };
    return store.rpc('loot_chest', a, 3);
  })
}
