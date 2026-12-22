/** jobs_list — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, emergency, state } = ctx
reg('jobs_list', '列出本客户端当前的 job（id/tool/state/progress）；CR 用来看"现在手里还有什么在跑"。', {}, async () => {
    const r = await store.rpc('jobs_list', {}, 10);
    if (Array.isArray(r?.jobs)) for (const job of r.jobs) emergency.noteJobInventory(job);
    return r;
  })
}
