import { withObservation } from './_shared.mjs'

export const name = 'memory_write'
export const description = '写入/追加当前 session 的插件记忆文件。'
export const parameters = {
  content: { type: 'string', required: true },
  mode: { type: 'string', enum: ['replace', 'append'], required: false },
}

export async function execute ({ memory, observation }, args) {
  try { return withObservation(observation, { ok: true, ...memory.write(args.content, args.mode || 'replace') }) } catch (e) { return withObservation(observation, { ok: false, error: e.message }) }
}
