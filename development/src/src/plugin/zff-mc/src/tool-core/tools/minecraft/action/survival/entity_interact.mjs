/** entity_interact — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('entity_interact', '右键/攻击实体；action=trade 打开村民交易菜单。', {
    entityId: z.number().int().optional(),
    uuid: z.string().optional(),
    action: z.enum(['use', 'attack', 'trade']).optional(),
    itemSlot: z.number().int().min(0).max(8).optional(),
    timeoutSeconds: t,
  }, async (a) => store.rpc('entity_interact', a, a.timeoutSeconds || 10))
}
