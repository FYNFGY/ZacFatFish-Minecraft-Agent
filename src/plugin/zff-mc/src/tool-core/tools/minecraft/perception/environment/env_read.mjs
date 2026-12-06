/** env_read — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { emergency, mirrorEnv, t, readEnvEnriched } = ctx
reg('env_read', '读取 mod 常驻采样的环境 inbox（位置/血量/氧气/时间/天气/当前 job/附近/警报/staleMs），并附带 areaScan、surfaceScan、layerFoot、playerState、inventoryDetail。', {
    timeoutSeconds: t,
  }, async (a) => {
    const env = await readEnvEnriched(a.timeoutSeconds || 3);
    emergency.updateEnv(env);
    const inventoryAlerts = emergency.consumeInventoryAlerts();
    if (inventoryAlerts.length) {
      env.alerts = [...(Array.isArray(env.alerts) ? env.alerts : []), ...inventoryAlerts];
      // Re-emit the line so this same env_read response's infoTxt carries INVENTORY_FULL too.
      for (const alert of inventoryAlerts) emergency.noteInventory(alert.message);
    }
    await mirrorEnv(env);
    return env;
  })
}
