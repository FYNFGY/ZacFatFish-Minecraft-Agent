import { withObservation } from './_shared.mjs'

export const name = 'task_list'
export const description = '列出本轮创建的任务（taskId/tool/state/jobId）。'
export const parameters = {}

export async function execute ({ observation, taskPool }) {
  return withObservation(observation, { ok: true, tasks: taskPool.list().map((t) => taskPool.status(t.id)) })
}
