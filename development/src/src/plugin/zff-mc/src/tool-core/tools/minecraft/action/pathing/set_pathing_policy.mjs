/** set_pathing_policy — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store, z } = ctx
reg('set_pathing_policy', 'Set whether pathing may break/place blocks (P1-10; default both false). No args returns the current policy.', {
    break: z.boolean().optional(),
    place: z.boolean().optional(),
  }, async (a) => store.rpc('set_pathing_policy', a, 5))
}
