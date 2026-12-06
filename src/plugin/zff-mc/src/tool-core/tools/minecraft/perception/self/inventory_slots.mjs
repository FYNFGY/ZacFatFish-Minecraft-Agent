/** inventory_slots — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, inventory, t } = ctx
reg('inventory_slots', 'List all 36 inventory slots with invSlot/menuSlot indices, item id, count and tool durability.', {
    timeoutSeconds: t,
  }, async (a) => store.rpc('inventory_slots', a, a.timeoutSeconds || 5))
}
