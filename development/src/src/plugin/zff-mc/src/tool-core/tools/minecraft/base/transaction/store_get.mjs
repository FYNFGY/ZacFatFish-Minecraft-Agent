/** store_get — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { store, cr, inventory, z, readModStore } = ctx
reg('store_get', '读 store：store=cr|mod。mod 只读（客户端写的 mod-store.json），cr 是 agent 自己的 store。', {
    store: z.enum(['cr', 'mod']),
    key: z.string().max(200).optional(),
    section: z.enum(['chat', 'env', 'inventory', 'backend']).optional(),
  }, async (a) => {
    if (a.store === 'mod') {
      const gd = await store.gameDir();
      const read = await readModStore(gd);
      if (!read.ok) return read;
      if (a.key) {
        const value = Object.prototype.hasOwnProperty.call(read.store, a.key) ? read.store[a.key] : null;
        return { ok: true, file: read.file, ageMs: read.ageMs, key: a.key, value };
      }
      if (a.section) {
        return { ok: true, file: read.file, ageMs: read.ageMs, key: a.section, value: read.store[a.section] ?? null };
      }
      return { ok: true, file: read.file, ageMs: read.ageMs, keys: Object.keys(read.store), store: read.store };
    }
    if (!a.key) return { ok: false, error: 'key_required', message: 'store=cr needs a key (use store_list to see them)' };
    const entry = await cr.get(a.key);
    return { ok: true, store: 'cr', key: a.key, found: !!entry, entry };
  })
}
