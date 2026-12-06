/** entity_query — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('entity_query', '查询客户端已跟踪的实体，含掉落物、生物和其他玩家。半径 >48 会自动改成分环扫描；空结果带 note（ISSUE-12）。', {
    radius: z.number().int().min(1).max(128).optional(),
    type: z.string().optional(),
    name: z.string().optional(),
    limit: z.number().int().min(1).max(200).optional(),
    timeoutSeconds: t,
  }, async (a) => store.rpc('entity_query', a, a.timeoutSeconds || 3))
}
