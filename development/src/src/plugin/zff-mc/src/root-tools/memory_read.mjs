import { withObservation } from './_shared.mjs'

export const name = 'memory_read'
export const description = '读取当前 session 的插件记忆文件。'
export const parameters = {}

export async function execute ({ memory, observation }) {
  try { return withObservation(observation, { ok: true, ...memory.read() }) } catch (e) { return withObservation(observation, { ok: false, error: e.message }) }
}
