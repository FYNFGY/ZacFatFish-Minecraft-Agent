/** break_entity — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('break_entity', '破坏实体（船/矿车/展示框/画/盔甲架）直到移除并报告掉落；不要用 mine_block 处理这些。', {
    entityId: z.number().int().optional(),
    uuid: z.string().optional(),
    type: z.string().optional(),
    radius: z.number().min(1).max(32).optional(),
    timeoutSeconds: z.number().int().min(1).max(600).optional(),
  }, async (a) => store.rpc('break_entity', a, a.timeoutSeconds || 60))
}
