/** throw_item — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('throw_item', '右键投掷/使用手里的物品（如末影之眼），返回生成的投射物实体 id。', {    item: z.string().optional(),
    slot: z.number().int().min(0).max(8).optional(),
    timeoutSeconds: t,
  }, async (a) => store.rpc('throw_item', a, a.timeoutSeconds || 5))
}
