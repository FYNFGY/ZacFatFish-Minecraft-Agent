import { withObservation } from './_shared.mjs'

export const name = 'wait_event'
export const description = '空转等待游戏事件，最多 30 秒。没有事件时返回空列表；这是唯一允许阻塞的调用。'
export const parameters = {
  timeoutSeconds: { type: 'number', description: '0..30，默认 10', required: false },
  limit: { type: 'number', description: '最多事件数', required: false },
}

export async function execute ({ runtime, observation }, args) {
  const timeout = Math.max(0, Math.min(30, Number(args.timeoutSeconds ?? 10)))
  const r = await runtime.invoke('wait_events', { timeoutSeconds: timeout, limit: args.limit ?? 20 }, {})
  const value = r.ok ? r.value : { ok: false, error: r.error }
  return withObservation(observation, { ok: r.ok, ...value, infoTxt: r.infoTxt || [] })
}
