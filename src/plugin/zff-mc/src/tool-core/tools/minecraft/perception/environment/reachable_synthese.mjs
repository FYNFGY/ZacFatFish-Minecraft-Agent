/** reachable_synthese — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { t, reachabilitySnapshot } = ctx
reg('reachable_synthese', '以玩家为中心扫描 15x15x4 的可达性，返回 2D 标记网格（o/+/-/=/*/l/u/d/t/%/&）。', {
    timeoutSeconds: t,
  }, async () => reachabilitySnapshot())
}
