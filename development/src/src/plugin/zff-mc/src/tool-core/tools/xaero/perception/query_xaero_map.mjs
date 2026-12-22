/** query_xaero_map — standalone tool; direct bridge calls only / xaero specific. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('query_xaero_map', 'M2：以玩家为中心生成通用地图（固定 <gameDir>/zff_map/query_xaero_map.png），叠加实体标记；a 是边长区块数（1..16，8 = 8×8 区块/128×128 方块）。不依赖 Xaero；Xaero 只做可选检测信息。', {
    a: z.number().int().min(1).max(16),
    mode: z.enum(['Full', 'Layered', 'Non']).optional(),
    y: z.number().int().optional(),
    timeoutSeconds: t,
  }, async (a) => {
    const mode = a.mode || 'Full';
    if (mode === 'Layered' && a.y === undefined) {
      return { ok: false, error: 'invalid_args', message: 'y is required for mode=Layered' };
    }
    return store.rpc('query_xaero_map', {
      a: a.a,
      mode,
      ...(a.y === undefined ? {} : { y: a.y }),
    }, a.timeoutSeconds || 10);
  })
}
