/** schematic_list — standalone tool; direct bridge calls only / create specific. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('schematic_list', '列出客户端 gameDir/schematics 下的 .nbt 蓝图。', {
    limit: z.number().int().min(1).max(500).optional(),
    timeoutSeconds: t,
  }, async (a) => store.rpc('schematic_list', { limit: a.limit || 200 }, a.timeoutSeconds || 5))
}
