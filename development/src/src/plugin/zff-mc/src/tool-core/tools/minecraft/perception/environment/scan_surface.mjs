/** scan_surface — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('scan_surface', '表面扫描：从眼睛对可达开放空间做 flood fill，只返回贴着开放空间的方块（surface/heightMap/pits/doors/containers）。mode=connected|los|fov。includeNonFull（默认 true）把门/活板门/栅栏门/床/告示牌也放进 surface（ISSUE-8）。', {
    center: z.array(z.number().int()).length(3).optional(),
    radius: z.number().int().min(1).max(64).optional(),
    mode: z.enum(['connected', 'los', 'fov']).optional(),
    includeNonFull: z.boolean().optional(),
    fovDegrees: z.number().int().min(10).max(180).optional(),
    faceSamples: z.number().int().min(1).max(9).optional(),
    maxRaySteps: z.number().int().min(8).max(256).optional(),
    includeEntities: z.boolean().optional(),
    block: z.string().optional(),
    maxSurface: z.number().int().min(32).max(8000).optional(),
    maxVisitedCells: z.number().int().min(1000).max(2000000).optional(),
    timeBudgetMs: z.number().int().min(50).max(5000).optional(),
    heightRadius: z.number().int().min(1).max(32).optional(),
    timeoutSeconds: t,
  }, async (a) => store.rpc('scan_surface', a, a.timeoutSeconds || 4))
}
