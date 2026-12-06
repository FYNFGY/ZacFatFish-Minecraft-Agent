/** inventory_swap — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('inventory_swap', '通过玩家背包菜单把主背包槽位与快捷栏槽位交换（服务端同步），用于把镐子/方块移到快捷栏。', {
    fromSlot: z.number().int().min(0).max(45),
    hotbarSlot: z.number().int().min(0).max(8),
    timeoutSeconds: t,
  }, async (a) => store.rpc('inventory_swap', a, a.timeoutSeconds || 5))
}
