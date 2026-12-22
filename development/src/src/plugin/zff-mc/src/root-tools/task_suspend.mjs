import { withObservation } from './_shared.mjs'

export const name = 'task_suspend'
export const description = '挂起任务（协作式；Bridge job 无法在 tick 中暂停，但脚本会在下一次 call 前停住）。'
export const parameters = { taskId: { type: 'string', required: true } }

export async function execute ({ observation, taskPool }, args) {
  return withObservation(observation, taskPool.suspend(args.taskId))
}
