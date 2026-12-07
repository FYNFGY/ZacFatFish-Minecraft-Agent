/** delete_item — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('delete_item', '服务端同步删除物品（快捷栏 SWAP + DROP_ALL_ITEMS + 校验；本地背包不被修改）。给 item 或 slot(0..35)；run 是丢完跑开距离，最少 3 格（太近会被自动捡回）。', {
    item: z.string().optional(),
    slot: z.number().int().min(0).max(35).optional(),
    run: z.number().int().min(0).max(12).optional(),
    timeoutSeconds: z.number().int().min(1).max(600).optional(),
  }, async (a) => store.rpc('delete_item', a, a.timeoutSeconds || 60))
}
