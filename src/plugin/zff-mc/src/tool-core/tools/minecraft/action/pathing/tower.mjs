/** tower — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { store, z, t, queryBlocks, blockFlags, playerBlock } = ctx
reg('tower', '跳起并在脚下放方块，连续搭高 blocks 格；item 省略时自动选择快捷栏里的真实方块（不会拿武器/工具）。', {
    blocks: z.number().int().min(1).max(64).optional(),
    item: z.string().optional(),
    timeoutSeconds: z.number().int().min(1).max(60).optional(),
    force: z.boolean().optional(),
  }, async (a) => {
    const h = a.blocks == null ? 1 : a.blocks;
    const p = await playerBlock();
    const positions = [];
    for (let dy = 0; dy <= h + 1; dy++) positions.push([p.x, p.y + dy, p.z]);
    const blocks = await queryBlocks(positions, 5);
    const by = new Map(blocks.map((b) => [`${b.pos?.[0]},${b.pos?.[1]},${b.pos?.[2]}`, b]));
    const column = [];
    const blocked = [];
    for (let dy = 0; dy <= h + 1; dy++) {
      const f = blockFlags(by.get(`${p.x},${p.y + dy},${p.z}`) || {});
      const cell = { dy, pos: [p.x, p.y + dy, p.z], id: f.id, air: f.air, nonFull: f.nonFull, loaded: f.loaded };
      column.push(cell);
      // Only the body (feet/head) is a hard block. A ceiling at dy>=2 is mined by TowerJob;
      // rejecting it here made natural caves/rooms look like "tower broken".
      if (dy <= 1 && (!f.air || !f.loaded)) blocked.push(cell);
    }
    if (blocked.length) {
      return {
        ok: false,
        error: 'tower_blocked',
        h,
        from: [p.x, p.y, p.z],
        column,
        blocked,
        message: `tower body is blocked at dy=${blocked[0].dy} (${blocked[0].id}); clear it first`,
      };
    }
    return store.rpc('tower', a, a.timeoutSeconds || 60);
  })
}
