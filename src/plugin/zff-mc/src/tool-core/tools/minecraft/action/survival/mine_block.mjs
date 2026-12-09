/** mine_block — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, optCoord } = ctx
reg('mine_block', '异步挖掘单个方块或 positions 列表；progress 带 blocksMined/total。force=true 时忽略工具等级/低耐久/脚下方块等预检，仍会尝试执行。立即返回 jobId。', {
    x: optCoord, y: optCoord, z: optCoord,
    positions: z.array(z.array(z.number().int()).length(3)).max(64).optional(),
    force: z.boolean().optional(),
    timeoutSeconds: z.number().int().min(1).max(600).optional(),
  }, async (a) => store.rpc('mine_block', a, a.timeoutSeconds || 60))
}
