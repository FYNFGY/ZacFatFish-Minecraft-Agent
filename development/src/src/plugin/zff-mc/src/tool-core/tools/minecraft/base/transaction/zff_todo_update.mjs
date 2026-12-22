/** zff_todo_update — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('zff_todo_update', '更新服务端 TodoList 任务的状态和备注（例如 running / cancelled）。', {
    id: z.string().min(1).max(80),
    status: z.enum(['pending', 'running', 'done', 'failed', 'cancelled']).optional(),
    note: z.string().max(2000).optional(),
  }, async (a) => store.rpc('zff_todo_update', { id: a.id, status: a.status || '', note: a.note || '' }, 15))
}
