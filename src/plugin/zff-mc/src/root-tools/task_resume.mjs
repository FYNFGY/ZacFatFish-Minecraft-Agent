import { withObservation } from './_shared.mjs'

export const name = 'task_resume'
export const description = '恢复被挂起的任务。'
export const parameters = { taskId: { type: 'string', required: true } }

export async function execute ({ observation, taskPool }, args) {
  return withObservation(observation, taskPool.resume(args.taskId))
}
