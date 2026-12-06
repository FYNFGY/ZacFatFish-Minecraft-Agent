/** zff_todo_add — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('zff_todo_add', '把任务加到服务端 TodoList（所有 AI 共享同一份清单）。spec 可是字符串或 {tool,args}/{steps}。', {
    title: z.string().min(1).max(300),
    priority: z.number().int().min(0).max(9).optional(),
    spec: z.union([z.string().max(8192), z.record(z.any())]).optional(),
    note: z.string().max(2000).optional(),
  }, async (a) => store.rpc('zff_todo_add', {
    title: a.title,
    priority: a.priority === undefined ? 5 : a.priority,
    spec: a.spec === undefined ? '' : (typeof a.spec === 'string' ? a.spec : JSON.stringify(a.spec)),
    note: a.note || '',
  }, 15))
}
