/** get_state — depends on shared tool helpers. */
export default function register (reg, ctx) {
  const { store, inventory, z, state, inventoryCounts, deltaOf, t } = ctx
reg('get_state', '读取玩家/世界/背包快照。compact=true（默认）只保留关键字段以加快响应；compact=false 返回完整数据。', {
    compact: z.boolean().optional(),
    timeoutSeconds: t,
  }, async (a) => {
    const full = await store.rpc('get_state', {}, a.timeoutSeconds || 5);
    if (a.compact === false || !full || !full.player) return full;
    const p = full.player;
    const w = full.world || {};
    const compact = {
      ok: true,
      player: {
        name: p.name, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch,
        blockX: p.blockX, blockY: p.blockY, blockZ: p.blockZ,
        health: p.health, maxHealth: p.maxHealth, food: p.food, saturation: p.saturation,
        xpLevel: p.xpLevel, xpProgress: p.xpProgress,
        onGround: p.onGround, inWater: p.inWater, underWater: p.underWater,
        // Ph6 ISSUE-2: sleeping is a *server* state, so it has to survive the compact projection or the
        // agent cannot tell "in bed" from "standing next to a bed".
        sleeping: p.sleeping, bedPos: p.bedPos, sleepTimer: p.sleepTimer,
        air: p.air, maxAir: p.maxAir,
        blockLight: p.blockLight, skyLight: p.skyLight, headBlockLight: p.headBlockLight,
        fluidAtFeet: p.fluidAtFeet, fluidAtFeetSource: p.fluidAtFeetSource,
        dimension: p.dimension, selectedSlot: p.selectedSlot, mainHand: p.mainHand,
        gameMode: p.gameMode, alive: p.alive,
        toolStatus: p.toolStatus ? {
          mainHand: p.toolStatus.mainHand,
          bestPickaxe: p.toolStatus.bestPickaxe,
          pickaxes: p.toolStatus.pickaxes,
          lowTools: p.toolStatus.lowTools,
          tools: p.toolStatus.tools,
        } : undefined,
        inventory: p.inventory ? {
          usedSlots: p.inventory.usedSlots,
          freeSlots: p.inventory.freeSlots,
          items: (p.inventory.items || []).slice(0, 18),
          hotbar: (p.inventory.hotbar || []).slice(0, 9),
        } : undefined,
      },
      world: {
        dimension: w.dimension, timeOfDay: w.timeOfDay, day: w.day,
        isDay: w.isDay, moonPhase: w.moonPhase,
        time: w.time, weather: w.weather,
        raining: w.raining, thundering: w.thundering, difficulty: w.difficulty,
        playerCount: w.playerCount, server: w.server,
      },
      screen: full.screen,
      damage: (full.damage || []).slice(0, 3),
      ghostCount: full.ghostCount,
      ghostEvents: (full.ghostEvents || []).slice(0, 3),
      bridge: full.bridge,
    };
    const cur = {
      health: p.health, food: p.food, air: p.air, xpLevel: p.xpLevel,
      blockLight: p.blockLight, fluidAtFeet: p.fluidAtFeet,
      usedSlots: p.inventory ? p.inventory.usedSlots : 0,
      counts: inventoryCounts(p.inventory),
    };
    const delta = deltaOf(ctx.state.lastCompact, cur);
    if (delta) compact.delta = delta;
    ctx.state.lastCompact = cur;
    return compact;
  })
}
