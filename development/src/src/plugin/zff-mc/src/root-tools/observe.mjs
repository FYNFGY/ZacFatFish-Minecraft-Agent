import { withObservation } from './_shared.mjs'

export const name = 'observe'
export const description = '立即返回最近的感知快照（不刷新、不阻塞）。'
export const parameters = {}

export async function execute ({ observation }) {
  return withObservation(observation, { ok: true, tool: 'observe' })
}
