/** scan_connected — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('scan_connected', '连通空间扫描（P1-1）：从玩家所在空腔做 flood fill，只返回能走到的空腔表面方块；门/栅栏门/活板门不阻断区域，实心墙后面的东西看不见。radius 1..64。', {
    center: z.array(z.number().int()).length(3).optional(),
    radius: z.number().int().min(1).max(64).optional(),
    heightRadius: z.number().int().min(1).max(32).optional(),
    maxSurface: z.number().int().min(32).max(8000).optional(),
    maxVisitedCells: z.number().int().min(1000).max(2000000).optional(),
    timeBudgetMs: z.number().int().min(50).max(5000).optional(),
    includeEntities: z.boolean().optional(),
    block: z.string().optional(),
    timeoutSeconds: t,
  }, async (a) => store.rpc('scan_connected', a, a.timeoutSeconds || 5))
}
