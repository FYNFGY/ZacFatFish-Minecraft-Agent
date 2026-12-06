/** schematicannon_print — standalone tool; direct bridge calls only / create specific. */
export default function register (reg, ctx) {
  const { store, z, sleep, state, t, coord } = ctx
reg('schematicannon_print', '操作大炮开始/停止打印并回读状态；start 会点击大炮 GUI 的播放按钮。', {
    x: coord, y: coord, z: coord,
    action: z.enum(['start', 'status', 'stop']).optional(),
    waitSeconds: z.number().int().min(0).max(120).optional(),
    timeoutSeconds: t,
  }, async (a) => {
    const action = a.action || 'start';
    const pos = { x: a.x, y: a.y, z: a.z };
    const before = await store.rpc('schematicannon_status', pos, 4);
    if (action === 'status') return { ok: true, action, status: before };
    if (action === 'start' && String(before?.state || '') === 'RUNNING') {
      return { ok: true, action, alreadyRunning: true, before, after: before };
    }
    let gui = null;
    let clicked = null;
    try {
      await store.rpc('container_open', pos, 10);
      gui = await store.rpc('gui_describe', {}, 4);
      const ws = Array.isArray(gui?.widgets) ? gui.widgets : [];
      const icons = ws.filter((w) => /IconButton/i.test(String(w?.type || '')))
        .sort((u, v) => Number(u.x || 0) - Number(v.x || 0));
      if (icons.length) {
        const target = action === 'stop' ? icons[icons.length - 1] : icons[0];
        clicked = { index: target.index, type: target.type, x: target.x, y: target.y };
        await store.rpc('gui_click', { index: target.index }, 5);
      }
      await store.rpc('gui_close', {}, 3).catch(() => null);
    } catch (e) {
      return { ok: false, action, error: 'gui_open_failed', message: String(e?.message || e), before };
    }
    const waitMs = Math.max(0, Math.min(120, a.waitSeconds == null ? 3 : Number(a.waitSeconds))) * 1000;
    const start = Date.now();
    let after = before;
    while (Date.now() - start <= waitMs) {
      await sleep(1000);
      try { after = await store.rpc('schematicannon_status', pos, 4); } catch { /* keep last */ }
      if (action === 'start' && (after?.state === 'RUNNING' || after?.state === 'STOPPED')) break;
    }
    return { ok: true, action, clicked, guiScreen: gui?.class ?? null, before, after };
  })
}
