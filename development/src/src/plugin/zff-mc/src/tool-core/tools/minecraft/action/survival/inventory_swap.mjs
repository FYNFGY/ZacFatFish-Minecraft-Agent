/** inventory_swap — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('inventory_swap', '把背包槽 fromSlot 与快捷栏 hotbarSlot 交换。fromSlot 是背包槽 0..35（0..8 快捷栏，9..35 主背包），不是容器菜单槽；36..45 仅兼容旧菜单槽调用。', {
    fromSlot: z.number().int().min(0).max(45),
    hotbarSlot: z.number().int().min(0).max(8),
    timeoutSeconds: t,
  }, async (a) => store.rpc('inventory_swap', a, a.timeoutSeconds || 5))
}
