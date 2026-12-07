/** walk_dir — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('walk_dir', '语义化移动（ISSUE-7）：direction=north/south/east/west（yaw 0→+Z 南，90→-X 西，180→-Z 北，270→+X 东）。返回 jobId。', {
    direction: z.enum(['north', 'south', 'east', 'west', 'n', 's', 'e', 'w', '+x', '-x', '+z', '-z']).optional(),
    yaw: z.number().optional(),
    ticks: z.number().int().min(1).max(400).optional(),
    jump: z.boolean().optional(),
    sprint: z.boolean().optional(),
    up: z.boolean().optional(),
    timeoutSeconds: z.number().int().min(1).max(60).optional(),
    force: z.boolean().optional(),
  }, async (a) => store.rpc('walk_dir', a, 3))
}
