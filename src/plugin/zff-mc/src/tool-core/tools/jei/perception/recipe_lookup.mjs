/** recipe_lookup — standalone tool; direct bridge calls only / jei specific. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('recipe_lookup', '按输出/输入物品查询运行时配方（RecipeManager + JEI 虚拟配方兜底）。不硬编码配方。', {
    query: z.string().min(1).max(200),
    kind: z.enum(['output', 'input', 'any']).optional(),
    limit: z.number().int().min(1).max(80).optional(),
    timeoutSeconds: t,
  }, async (a) => store.rpc('recipe_lookup', a, a.timeoutSeconds || 5))
}
