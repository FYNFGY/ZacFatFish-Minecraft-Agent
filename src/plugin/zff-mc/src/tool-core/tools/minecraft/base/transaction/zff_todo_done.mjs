/** zff_todo_done — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('zff_todo_done', '把服务端 TodoList 的一个任务标记为 done。', {
    id: z.string().min(1).max(80),
  }, async (a) => store.rpc('zff_todo_done', { id: a.id }, 15))
}
