import { spawnSync } from 'node:child_process'

/** Kill a child and all descendants. On Windows use taskkill /T; elsewhere kill the group. */
export function killTree (pid) {
  const n = Number(pid)
  if (!Number.isInteger(n) || n <= 0) return { ok: false, error: 'bad_pid' }
  if (process.platform === 'win32') {
    const r = spawnSync('taskkill', ['/PID', String(n), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    return { ok: r.status === 0, status: r.status }
  }
  try {
    process.kill(-n, 'SIGKILL')
    return { ok: true, group: true }
  } catch {
    try { process.kill(n, 'SIGKILL'); return { ok: true } } catch (e) { return { ok: false, error: e.message } }
  }
}
