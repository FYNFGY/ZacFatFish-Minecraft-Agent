/** dump_junk — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('dump_junk', '前往附近丢垃圾：整组丢出后立刻跑开，避免掉落物被吸回来。target=想要的空格数。', {
    target: z.number().int().min(1).max(20).optional(),
    run: z.number().int().min(3).max(12).optional(),
    all: z.boolean().optional(),
    timeoutSeconds: z.number().int().min(1).max(600).optional(),
  }, async (a) => store.rpc('dump_junk', a, a.timeoutSeconds || 120))
}
