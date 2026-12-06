/** container_read — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z, t } = ctx
reg('container_read', '读取当前打开的容器菜单；默认只返回非空槽（省 token），full:true 返回全部槽位。标记哪些是玩家背包槽。', {
    full: z.boolean().optional(),
    timeoutSeconds: t,
  }, async (a) => store.rpc('container_read', a, a.timeoutSeconds || 10))
}
