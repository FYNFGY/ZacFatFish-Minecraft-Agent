/** zff_todo_clear — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store } = ctx
reg('zff_todo_clear', '清空服务端 TodoList。', {}, async () => store.rpc('zff_todo_clear', {}, 15))
}
