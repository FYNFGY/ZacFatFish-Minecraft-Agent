import { withObservation } from './_shared.mjs'

export const name = 'task_status'
export const description = '查询任务状态与结果。'
export const parameters = { taskId: { type: 'string', required: true } }

export async function execute ({ observation, taskPool }, args) {
  const s = taskPool.status(args.taskId)
  return withObservation(observation, s ? { ok: true, ...s } : { ok: false, error: 'unknown_task', taskId: args.taskId })
}
