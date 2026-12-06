/** query — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { z, t, queryEntities } = ctx
reg('query', 'query_entities 的短别名（M1）。参数同 query_entities。', {
    radius: z.number().int().min(1).max(128).optional(),
    types: z.array(z.string()).optional(),
    includeSelf: z.boolean().optional(),
    limit: z.number().int().min(1).max(200).optional(),
    timeoutSeconds: t,
  }, queryEntities)
}
