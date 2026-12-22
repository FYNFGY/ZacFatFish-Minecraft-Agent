/** hotbar — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, t } = ctx
reg('hotbar', '读取快捷栏 9 个槽位的物品（快速检查手上的工具/方块）。', {
    timeoutSeconds: t,
  }, async (a) => store.rpc('hotbar', a, a.timeoutSeconds || 5))
}
