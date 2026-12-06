/** bow_probe — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, t } = ctx
reg('bow_probe', '诊断用：读取主手/副手/箭数/使用状态/服务端弹药物。', {
    timeoutSeconds: t,
  }, async (a) => store.rpc('bow_probe', {}, a.timeoutSeconds || 3))
}
