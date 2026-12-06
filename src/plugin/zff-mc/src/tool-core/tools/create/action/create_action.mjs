/** create_action — standalone tool; direct bridge calls only / create specific. */
export default function register (reg, ctx) {
  const { store, z, t, coord } = ctx
reg('create_action', 'Create 机械动力交互统一入口：真实右键/潜行右键/空手，支持置物台、手摇曲柄、机械手、分液池、漏斗、货运蛙港、黄铜扳手；action=gui 时在交互后返回 GUI 描述。', {
    action: z.enum(['use', 'sneak_use', 'empty_hand', 'wrench', 'wrench_sneak', 'probe', 'gui']),
    x: coord, y: coord, z: coord,
    item: z.string().optional(),
    face: z.enum(['up', 'down', 'north', 'south', 'east', 'west']).optional(),
    timeoutSeconds: t,
  }, async (a) => {
    const x = a.x, y = a.y, z = a.z;
    const selectItem = async (itemId) => {
      const inv = await store.rpc('inventory_slots', {}, 4);
      const slots = Array.isArray(inv?.slots) ? inv.slots : [];
      const hit = slots.find((s) => s && s.id === itemId && Number(s.count) > 0);
      if (!hit) throw new Error(`item_not_found: ${itemId}`);
      const invSlot = Number(hit.invSlot ?? hit.slot);
      if (!Number.isInteger(invSlot) || invSlot < 0) throw new Error(`bad_slot_for: ${itemId}`);
      if (invSlot > 8) throw new Error(`item_not_in_hotbar: ${itemId} (slot ${invSlot})`);
      await store.rpc('select_slot', { slot: invSlot }, 3);
      return invSlot;
    };
    if (a.action === 'probe') return store.rpc('create_probe', { x, y, z }, a.timeoutSeconds || 4);
    if (a.action === 'wrench' || a.action === 'wrench_sneak') await selectItem(a.item || 'create:wrench');
    else if (a.item) await selectItem(a.item);
    const before = await store.rpc('create_probe', { x, y, z }, 4).catch(() => null);
    const useArgs = {
      x, y, z,
      mode: 'block',
      ...(a.face ? { face: a.face } : {}),
      ...(a.action === 'empty_hand' ? { hand: 'empty' } : {}),
      ...(a.action === 'sneak_use' || a.action === 'wrench_sneak' ? { sneak: true } : {}),
    };
    let used = null;
    let usedError = null;
    try {
      used = await store.rpc('use_block', useArgs, 15);
    } catch (e) {
      usedError = { error: e?.code ?? String(e?.message ?? e) };
    }
    let gui = null;
    if (a.action === 'gui' || used) {
      try { gui = await store.rpc('gui_describe', {}, 4); } catch { /* no screen */ }
    }
    let after = null;
    try { after = await store.rpc('create_probe', { x, y, z }, 4); } catch { /* not a BE */ }
    return {
      ok: !usedError,
      action: a.action,
      pos: [x, y, z],
      used,
      ...(usedError ? { usedError } : {}),
      before,
      after,
      ...(gui ? { gui } : {}),
    };
  })
}
