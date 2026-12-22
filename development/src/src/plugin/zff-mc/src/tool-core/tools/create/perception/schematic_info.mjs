/** schematic_info — depends on shared tool helpers / create specific. */
export default function register (reg, ctx) {
  const { z, t, installedSchematic, path, readSchematic } = ctx
reg('schematic_info', '读取本地 .nbt 蓝图的尺寸、方块数、调色板和 DataVersion。', {
    name: z.string().max(200).optional(),
    path: z.string().max(500).optional(),
    timeoutSeconds: t,
  }, async (a) => {
    let filePath = a.path;
    let file = null;
    if (!filePath) {
      const f = await installedSchematic(a.name);
      filePath = f.path;
      file = f;
    }
    return { ok: true, ...readSchematic(filePath), ...(file ? { file } : {}) };
  })
}
