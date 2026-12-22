/** combat_auto — depends on other tools / orchestration. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('combat_auto', '扫描最近的敌对生物，并为最近的至多 N 个目标启动 combat_attack（内建 AutoAim）。', {
    maxTargets: z.number().int().min(1).max(4).optional(),
    timeoutSeconds: t,
  }, async (a) => {
    const env = await store.rpc('env_read', {}, 3);
    const monsters = (Array.isArray(env?.monsters) ? env.monsters : [])
      .filter((m) => m && Number.isFinite(Number(m.id)))
      .sort((x, y) => Math.hypot(Number(x.x), Number(x.z)) - Math.hypot(Number(y.x), Number(y.z)))
      .slice(0, a.maxTargets || 2);
    const started = [];
    for (const m of monsters) {
      try {
        const r = await store.rpc('combat_attack', { entityId: Number(m.id), weapon: 'auto', timeoutSeconds: 20 }, 5);
        started.push({ entityId: m.id, type: m.type, jobId: r?.jobId ?? null });
      } catch (e) {
        started.push({ entityId: m.id, type: m.type, error: e?.code ?? String(e?.message ?? e) });
      }
    }
    return { ok: true, started, seen: monsters.length, autoaim: true };
  })
}
