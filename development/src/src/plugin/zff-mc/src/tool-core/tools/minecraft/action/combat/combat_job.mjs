/** combat_job — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('combat_job', '运行数据驱动的语义战斗 job：target + states（face/shield/unshield/move/retreat/attack/wait/select） + on 事件转移（shield_hit/target_dead/target_attacking/distance_*/health_*/other_enemies_lte/action_done）+ timeout。AI 可自定义物种战法。', {
    spec: z.record(z.any()),
    timeoutSeconds: z.number().int().min(10).max(60).optional(),
  }, async (a) => store.rpc('combat_job', a, (a.timeoutSeconds || 60) + 10))
}
