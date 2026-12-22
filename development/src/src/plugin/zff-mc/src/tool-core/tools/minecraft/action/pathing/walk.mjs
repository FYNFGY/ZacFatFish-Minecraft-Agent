/** walk — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('walk', '按世界朝向走一小段（真实客户端移动），可 jump 跳下、sprint 疾跑、up 上浮/爬台阶。', {
    yaw: z.number().optional(),
    ticks: z.number().int().min(1).max(400).optional(),
    jump: z.boolean().optional(),
    sprint: z.boolean().optional(),
    up: z.boolean().optional(),
    timeoutSeconds: z.number().int().min(1).max(60).optional(),
    force: z.boolean().optional(),
  }, async (a) => store.rpc('walk', a, 3))
}
