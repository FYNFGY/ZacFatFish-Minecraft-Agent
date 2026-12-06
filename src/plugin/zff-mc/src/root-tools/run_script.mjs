import { withObservation } from './_shared.mjs'

export const name = 'run_script'
export const description = '执行一段受限 JS 事务脚本。可用: await call(tool,args), observe(), sleep(ms), log(), cancelled(), suspended()。返回 taskId；脚本在后台工作池运行。'
export const parameters = {
  script: { type: 'string', required: true },
  timeoutMs: { type: 'number', required: false },
}

export async function execute ({ taskPool, scriptRunner, observation }, args) {
  if (String(args.script || '').length > 128 * 1024) return { ok: false, error: 'script_too_large' }
  const task = taskPool.submit({
    tool: 'run_script',
    args: { bytes: String(args.script || '').length },
    run: (t) => scriptRunner.run(args.script, { taskId: t.id, timeoutMs: args.timeoutMs }),
  })
  return withObservation(observation, { ok: true, taskId: task.id, state: task.state, tool: 'run_script' })
}
