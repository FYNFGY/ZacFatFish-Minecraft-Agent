/** combat_status — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { t } = ctx
reg('combat_status', '战斗能力：内建 AutoAim 永远启用；战斗逻辑全部内置在 Bridge 模组中。', {
    timeoutSeconds: t,
  }, async () => ({
    ok: true,
    autoaim: { enabled: true, builtIn: true, canDisable: false },
    combatModes: ['off', 'defend', 'aggressive'],
  }))
}
