/** batch — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('batch', '把一串 mine/place/use 操作打包成任务顺序执行，中途不查询状态；整批完成后一次性回读校验（verifiedOk/unverified）。', {
    ops: z.array(z.object({
      op: z.enum(['place', 'mine', 'use']),
      x: z.number().int(), y: z.number().int(), z: z.number().int(),
      face: z.string().optional(),
      item: z.string().optional(),
    })).min(1).max(2048),
    force: z.boolean().optional(),
    timeoutSeconds: t,
  }, async (a) => store.rpc('batch', a, 3))
}
