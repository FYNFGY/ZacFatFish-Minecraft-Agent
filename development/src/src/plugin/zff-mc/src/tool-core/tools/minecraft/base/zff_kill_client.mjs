/** zff_kill_client — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { store, workspace, z, sleep, path } = ctx
reg('zff_kill_client', '管理员下线（§2.6）第 2 步：先 disconnect，10 s 内没退出就结束该客户端进程。只允许作用于当前已附加实例的 gameDir。', {
    reason: z.string().max(200).optional(),
    dryRun: z.boolean().optional(),
  }, async (a) => {
    const gd = await store.gameDir();
    if (!gd) return { ok: false, error: 'no_client', message: '没有已附加的客户端实例' };
    const before = await store.listInstances(false).catch(() => []);
    let disconnected = false;
    try {
      await store.rpc('disconnect', {}, 10);
      disconnected = true;
    } catch { /* the client may already be gone */ }
    if (a.dryRun) return { ok: true, dryRun: true, gameDir: gd, disconnected, before: before.length };
    const deadline = Date.now() + 10_000;
    let alive = true;
    while (Date.now() < deadline) {
      await sleep(500);
      const now = await store.listInstances(false).catch(() => []);
      alive = now.some((x) => x.gameDir === gd);
      if (!alive) break;
    }
    let killed = false;
    let killDetail = null;
    if (alive) {
      try {
        const { execFile } = await import('node:child_process');
        const script = `$p = Get-CimInstance Win32_Process -Filter "Name='java.exe'" | Where-Object { $_.CommandLine -like '*${gd.replace(/'/g, "''")}*' } | Select-Object -First 1 -ExpandProperty ProcessId; if ($p) { Stop-Process -Id $p -Force; $p }`;
        killDetail = await new Promise((resolve) => {
          execFile('powershell', ['-NoProfile', '-Command', script], { windowsHide: true, timeout: 15_000 }, (err, stdout) => {
            resolve({ error: err ? String(err.message) : null, pid: String(stdout || '').trim() });
          });
        });
        killed = !!(killDetail && killDetail.pid);
      } catch (e) {
        killDetail = { error: String(e && e.message ? e.message : e) };
      }
    }
    const stamp = { terminated: true, at: Date.now(), reason: a.reason || null, gameDir: gd, disconnected, killed, killDetail };
    try {
      const fsp2 = await import('node:fs/promises');
      await fsp2.mkdir(path.join(workspace, 'runtime'), { recursive: true });
      await fsp2.writeFile(path.join(workspace, 'runtime', 'zff-runtime.json'), JSON.stringify(stamp, null, 2), 'utf8');
    } catch { /* the marker is advisory */ }
    return { ok: true, ...stamp };
  })
}
