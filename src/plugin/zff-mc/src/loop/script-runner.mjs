/**
 * ZFF MC / src/loop/script-runner.mjs
 *
 * A deliberately small transaction DSL for LLM-authored scripts. The script can
 * only call game tools, read the observation cache, sleep, and log. No fs/network/
 * process access is exposed.
 *
 * Example:
 *   const s = await call('get_state', {compact:true})
 *   await call('path_to', {x:100,y:64,z:100})
 *   await sleep(1000)
 *   log('done')
 */
import vm from 'node:vm'

function valueOf (r) {
  if (!r) return null
  if (r.ok === false) {
    const e = new Error(r.error?.message || r.error?.error || 'tool failed')
    e.code = r.error?.error || 'tool_failed'
    throw e
  }
  return r.value
}

export class ScriptRunner {
  constructor ({ runtime, observation, taskPool, maxMs = 60_000 } = {}) {
    this.runtime = runtime
    this.observation = observation
    this.taskPool = taskPool
    this.maxMs = maxMs
  }

  async run (source, { taskId = null, timeoutMs = null } = {}) {
    const limit = Math.min(Number(timeoutMs) || this.maxMs, 10 * 60_000)
    const logs = []
    const started = Date.now()
    const task = taskId ? this.taskPool?.get(taskId) : null
    const assertLive = () => {
      if (task?.cancelled) throw new Error('task cancelled')
      if (Date.now() - started > limit) throw new Error('script timeout')
    }
    const gate = async () => {
      while (task?.suspended) {
        assertLive()
        await new Promise((r) => { const t = setTimeout(r, 50); t.unref?.() })
      }
      assertLive()
    }
    const context = {
      call: async (name, args = {}) => {
        await gate()
        return valueOf(await this.runtime.invoke(String(name), args || {}, {}))
      },
      observe: () => this.observation?.snapshot?.() || {},
      sleep: async (ms) => {
        await gate()
        const left = limit - (Date.now() - started)
        if (left <= 0) throw new Error('script timeout')
        await new Promise((r) => setTimeout(r, Math.max(0, Math.min(Number(ms) || 0, left))))
        assertLive()
      },
      log: (...args) => { logs.push(args.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' ')) },
      cancelled: () => Boolean(task?.cancelled),
      suspended: () => Boolean(task?.suspended),
      now: () => Date.now(),
    }
    const code = `(async () => {\n${String(source || '')}\n})()`
    const script = new vm.Script(code, { filename: 'zff-script.js' })
    let timeoutTimer = null
    const timeoutPromise = new Promise((_, reject) => {
      timeoutTimer = setTimeout(() => reject(new Error('script timeout')), limit)
      timeoutTimer.unref?.()
    })
    try {
      const result = await Promise.race([
        script.runInNewContext(context, { timeout: limit }),
        timeoutPromise,
      ])
      return { ok: true, result: result ?? null, logs, ms: Date.now() - started }
    } finally {
      if (timeoutTimer) clearTimeout(timeoutTimer)
    }
  }
}
