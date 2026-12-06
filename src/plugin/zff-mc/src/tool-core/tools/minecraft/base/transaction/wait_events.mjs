/** wait_events — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { store, z, readEnvEnriched } = ctx
reg('wait_events', '阻塞等待游戏事件（聊天/受伤/死亡/复活），返回事件；最多 30 秒，超出按 30 秒。结束后自动附带 env_read（含 areaScan/surfaceScan/layerFoot/playerState/inventoryDetail）。', {
    timeoutSeconds: z.number().int().min(0).max(120).optional(),
    limit: z.number().int().min(1).max(100).optional(),
    since: z.number().int().min(0).optional(),
  }, async (a) => {
    const requested = a.timeoutSeconds == null ? 5 : Number(a.timeoutSeconds);
    const timeoutSeconds = Math.min(30, Math.max(0, Number.isFinite(requested) ? requested : 5));
    const result = await store.rpc('wait_events', { ...a, timeoutSeconds }, Math.max(2, timeoutSeconds + 5));
    let env = null;
    let envError = null;
    try {
      env = await readEnvEnriched(4);
    } catch (e) {
      envError = String(e?.message || e);
    }
    return { ...result, timeoutSeconds, capped: requested > 30, env, ...(envError ? { envError } : {}) };
  })
}
