/** query_env_info — standalone tool; direct bridge calls only / serene specific. */
export default function register (reg, ctx) {
  const { store, t } = ctx
reg('query_env_info', '立即读取环境：声音字幕、游戏/现实时间、天气、季节（Serene Seasons 可选）。不创建 job。', {
    timeoutSeconds: t,
  }, async (a) => store.rpc('env_info', {}, a.timeoutSeconds || 3))
}
