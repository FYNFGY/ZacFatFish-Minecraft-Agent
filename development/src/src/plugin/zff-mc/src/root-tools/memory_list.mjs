import { withObservation } from './_shared.mjs'

export const name = 'memory_list'
export const description = '列出工作区内的 session 记忆文件。'
export const parameters = {}

export async function execute ({ memory, observation }) {
  try { return withObservation(observation, memory.list()) } catch (e) { return withObservation(observation, { ok: false, error: e.message }) }
}
