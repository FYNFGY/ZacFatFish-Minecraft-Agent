/** query_entities — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { z, t, queryEntities } = ctx
reg('query_entities', 'M1：返回半径内所有已加载实体（玩家/生物/怪物/掉落物/投射物/船/矿车/展示框/模组实体）。radius 1..128，默认 16；limit 默认 200；按距离排序；total/truncated 反映截断。旧名 entity_query 继续保留。', {
    radius: z.number().int().min(1).max(128).optional(),
    types: z.array(z.string()).optional(),
    includeSelf: z.boolean().optional(),
    limit: z.number().int().min(1).max(200).optional(),
    timeoutSeconds: t,
  }, queryEntities)
}
