/** parallel — depends on other tools / orchestration. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('parallel', '并行执行 2–4 个短查询（如 scan_area/get_state/entity_query），用于边走边观察；返回每个调用的结果。', {
    calls: z.array(z.object({ tool: z.string(), args: z.record(z.any()).optional() })).min(2).max(4),
  }, async (a) => {
    const results = await Promise.all(a.calls.map(async (call) => {
      try {
        const result = await store.rpc(call.tool, call.args || {}, 10);
        return { tool: call.tool, ok: true, result };
      } catch (e) {
        return { tool: call.tool, ok: false, error: e && e.message ? e.message : String(e) };
      }
    }));
    return { ok: true, results };
  })
}
