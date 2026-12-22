/** mc_instances — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { store, z, path, sanitizeInstance } = ctx
reg('mc_instances', '列出实例心跳文件；默认只返回 20 秒内仍存活的实例。不会返回 token。Ph7 起每个实例带 `username`（桥接上报的游戏内名字，未进世界为 null）与 `inWorld`。', {
    includeExpired: z.boolean().optional(),
    withUsername: z.boolean().optional(),
  }, async (a) => {
    const list = a.withUsername === false
      ? (await store.listInstances(!!a.includeExpired)).map((x) => sanitizeInstance(x, x.path))
      : await store.describeInstances(!!a.includeExpired);
    return { dir: store.dir, instances: list, count: list.length };
  })
}
