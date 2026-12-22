/** schematicannon_load — depends on shared tool helpers / create specific. */
export default function register (reg, ctx) {
  const { store, inventory, z, sleep, t, coord, snbtString, loadSchematicMeta, path } = ctx
reg('schematicannon_load', '把已下载蓝图装载到大炮，设置绝对锚点/朝向，并把物品移入蓝图槽；大炮会按锚点自动开始打印。', {
    x: coord, y: coord, z: coord,
    name: z.string().max(200),
    anchor: z.tuple([z.number().int(), z.number().int(), z.number().int()]).optional(),
    rotation: z.enum(['none', 'clockwise_90', '180', 'counterclockwise_90']).optional(),
    mirror: z.enum(['none', 'left_right', 'front_back']).optional(),
    fuel: z.number().int().min(0).max(64).optional(),
    creativeCrate: z.boolean().optional(),
    placeCannon: z.boolean().optional(),
    overwrite: z.boolean().optional(),
    timeoutSeconds: t,
  }, async (a) => {
    const loaded = await loadSchematicMeta(a.name);
    const [sx, sy, sz] = loaded.meta.size;
    const anchor = a.anchor || [a.x + 3, a.y, a.z];
    if (a.placeCannon) {
      const st = await store.rpc('get_state', { compact: true }, 4);
      const name = st?.player?.name || 'player';
      const set = await store.rpc('command', { command: `setblock ${a.x} ${a.y} ${a.z} create:schematicannon` }, 10);
      if (set?.known === false) throw new Error('command_unknown_setblock');
      // owner is only used by the server-side uploaded path; the client cannon reads gameDir/schematics.
      a.owner = name;
    }
    const owner = (await store.rpc('get_state', { compact: true }, 4))?.player?.name || 'player';
    const parts = [
      `create:schematic_file=${snbtString(loaded.file.name)}`,
      `create:schematic_owner=${snbtString(owner)}`,
      `create:schematic_anchor=[I;${anchor[0]},${anchor[1]},${anchor[2]}]`,
      `create:schematic_deployed=true`,
      `create:schematic_bounds=[I;${sx},${sy},${sz}]`,
    ];
    if (a.rotation) parts.push(`create:schematic_rotation=${snbtString(a.rotation)}`);
    if (a.mirror) parts.push(`create:schematic_mirror=${snbtString(a.mirror)}`);
    const fuel = Math.max(0, Math.min(64, a.fuel == null ? 64 : Number(a.fuel)));
    // Minecraft's chat command limit is 256 chars. We create the item server-side, then use real
    // container clicks to move it into the cannon slot; this keeps the server authoritative.
    const give = `give @s create:schematic[${parts.join(',')}]`;
    if (give.length > 255) throw new Error(`give_command_too_long:${give.length}`);
    await store.rpc('command', { command: 'clear @s create:schematic' }, 10).catch(() => null);
    if (a.placeCannon) {
      await store.rpc('command', { command: `setblock ${a.x} ${a.y} ${a.z} create:schematicannon` }, 10).catch(() => null);
    }
    if (a.creativeCrate) {
      await store.rpc('command', { command: `setblock ${a.x + 1} ${a.y} ${a.z} create:creative_crate` }, 10).catch(() => null);
    }
    const g = await store.rpc('command', { command: give }, 15);
    if (g?.known === false) throw new Error('command_unknown_give');
    // give is synchronous server-side, but the client inventory packet can arrive a tick later.
    let hasSchematic = false;
    for (let i = 0; i < 12; i++) {
      await sleep(250);
      try {
        const inv = await store.rpc('inventory_slots', {}, 4);
        hasSchematic = (inv?.slots || []).some((s) => s?.id === 'create:schematic' && Number(s.count) > 0);
      } catch { /* retry */ }
      if (hasSchematic) break;
    }
    if (!hasSchematic) throw new Error('schematic_give_not_visible');
    // Move near the cannon so the container menu is in reach.
    await store.rpc('command', { command: `tp @s ${a.x} ${a.y + 2} ${a.z}` }, 10).catch(() => null);
    await sleep(250);
    let movedItem = null;
    let movedFuel = null;
    let gui = null;
    try {
      await store.rpc('container_open', { x: a.x, y: a.y, z: a.z }, 12);
      gui = await store.rpc('container_read', { full: true }, 8);
      const slots = Array.isArray(gui?.slots) ? gui.slots : [];
      const slotId = (s) => s?.item?.id ?? s?.id;
      const slotCount = (s) => Number(s?.item?.count ?? s?.count ?? 0);
      const cannonSlot0 = slots.find((s) => s && !s.playerInventory && Number(s.containerSlot) === 0);
      const sch = slots.find((s) => s && s.playerInventory && slotId(s) === 'create:schematic' && slotCount(s) > 0);
      if (!cannonSlot0 || !sch) throw new Error('schematic_or_cannon_slot_not_found');
      movedItem = await store.rpc('container_move', { fromSlot: sch.index, toSlot: cannonSlot0.index, mode: 'move', count: 1 }, 12);
      if (fuel > 0) {
        await store.rpc('command', { command: `give @s minecraft:gunpowder ${fuel}` }, 10).catch(() => null);
        for (let i = 0; i < 12; i++) {
          await sleep(250);
          gui = await store.rpc('container_read', { full: true }, 8);
          const ss = Array.isArray(gui?.slots) ? gui.slots : [];
          if (ss.some((s) => s && s.playerInventory && s.id === 'minecraft:gunpowder' && Number(s.count) > 0)) break;
        }
        gui = await store.rpc('container_read', { full: true }, 8);
        const slots2 = Array.isArray(gui?.slots) ? gui.slots : [];
        const cannonSlot4 = slots2.find((s) => s && !s.playerInventory && Number(s.containerSlot) === 4);
        const gp = slots2.find((s) => s && s.playerInventory && slotId(s) === 'minecraft:gunpowder' && slotCount(s) > 0);
        if (cannonSlot4 && gp) {
          movedFuel = await store.rpc('container_move', { fromSlot: gp.index, toSlot: cannonSlot4.index, mode: 'move', count: Math.min(fuel, slotCount(gp)) }, 12);
        }
      }
      await store.rpc('container_close', {}, 5).catch(() => null);
    } catch (e) {
      await store.rpc('container_close', {}, 5).catch(() => null);
      throw new Error(`load_gui_failed: ${String(e?.message || e)}`);
    }
    await sleep(500);
    const moveSummary = (m) => m ? { ok: m.ok, mode: m.mode, moved: m.moved, verified: m.verified } : null;
    return {
      ok: true,
      schematic: loaded.file.name,
      size: loaded.meta.size,
      anchor,
      rotation: a.rotation || 'none',
      mirror: a.mirror || 'none',
      fuel,
      creativeCrate: !!a.creativeCrate,
      commandSent: true,
      movedItem: moveSummary(movedItem),
      movedFuel: moveSummary(movedFuel),
      status: await store.rpc('schematicannon_status', { x: a.x, y: a.y, z: a.z }, 4).catch((e) => ({ ok: false, error: String(e?.message || e) })),
    };
  })
}
