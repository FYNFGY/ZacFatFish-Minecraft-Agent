/** collect_drops — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { store, z, state, waitJob } = ctx
reg('collect_drops', '走向附近掉落物并捡起，直到半径内没有物品或超时；捡不到时用 path_to 走到掉落物所在高度再试。', {
    radius: z.number().min(1).max(16).optional(),
    timeoutSeconds: z.number().int().min(1).max(60).optional(),
  }, async (a) => {
    const radius = a.radius || 8;
    const seconds = a.timeoutSeconds || 60;
    const first = await store.rpc('collect_drops', a, seconds);
    // collect_drops is a job: wait for its terminal state before reading metrics, otherwise the
    // fallback below would always run (the start answer has no metrics yet).
    const done1 = first && first.jobId ? await waitJob(a.jobId || first.jobId, seconds, store, 'collect_drops') : first;
    const collected = (done1 && done1.metrics && Number(done1.metrics.collected)) || 0;
    // A done job with 0 collected means: it walked around and could not reach anything (2D walk_to),
    // so the vertical fallback below is exactly the case that must still run.
    if (collected > 0) return { ...done1, retriedWithPath: false };

    // The drop may sit one or two blocks above/below the player (walk_to is 2D). Find the nearest
    // item, walk to its exact block with Baritone, then collect once more.
    let items = null;
    try {
      items = await store.rpc('entity_query', { radius: radius + 4, type: 'item' }, 5);
    } catch { /* no items */ }
    const near = ((items && items.entities) || []).sort((x, y) => (x.distance || 0) - (y.distance || 0))[0];
    if (!near) return { ...done1, retriedWithPath: false, nearestItem: null };
    let pathJob = null;
    try {
      pathJob = await store.rpc('path_to', { x: near.blockX, y: near.blockY, z: near.blockZ, range: 1 }, 30);
    } catch { /* keep the first result */ }
    if (pathJob && pathJob.jobId) {
      for (let i = 0; i < 120; i++) {
        await new Promise((r) => setTimeout(r, 400));
        const st = await store.rpc('job_status', { jobId: pathJob.jobId }, 5).catch(() => null);
        if (!st || ['done', 'failed', 'cancelled'].includes(st.state)) break;
      }
    }
    const second = await store.rpc('collect_drops', a, seconds);
    const done2 = second && second.jobId ? await waitJob(second.jobId, seconds, store, 'collect_drops') : second;
    return {
      ...done2,
      retriedWithPath: !!(pathJob && pathJob.jobId),
      firstPass: { state: done1 && done1.state, collected },
      nearestItem: [near.blockX, near.blockY, near.blockZ],
    };
  })
}
