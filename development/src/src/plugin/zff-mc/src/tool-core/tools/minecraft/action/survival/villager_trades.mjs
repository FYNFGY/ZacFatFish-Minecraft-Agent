/** villager_trades — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, t } = ctx
reg('villager_trades', '读取当前村民菜单的报价（付款 A/B、结果、uses、maxUses、是否售罄）。', {
    timeoutSeconds: t,
  }, async (a) => store.rpc('villager_trades', a, a.timeoutSeconds || 10))
}
