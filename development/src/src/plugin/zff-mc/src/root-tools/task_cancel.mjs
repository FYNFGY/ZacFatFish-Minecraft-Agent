import { withObservation } from './_shared.mjs'

export const name = 'task_cancel'
export const description = '取消任务；若任务已关联 Bridge job，同时取消该 job。'
export const parameters = { taskId: { type: 'string', required: true } }

export async function execute ({ observation, taskPool }, args) {
  return withObservation(observation, await taskPool.cancel(args.taskId))
}
