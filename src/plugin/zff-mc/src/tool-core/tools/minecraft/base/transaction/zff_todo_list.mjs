/** zff_todo_list — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store } = ctx
reg('zff_todo_list', '列出服务端 TodoList 的全部任务（id/status/priority/spec/jobId/actorId）。', {}, async () => store.rpc('zff_todo_list', {}, 15))
}
