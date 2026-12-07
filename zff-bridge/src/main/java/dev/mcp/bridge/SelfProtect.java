package dev.mcp.bridge;

import net.minecraft.client.Minecraft;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.monster.Creeper;
import net.minecraft.world.entity.monster.Enemy;

import java.util.List;

/**
 * Self protection: on a nearby creeper or damage from a non-player hostile it cancels other jobs
 * and flees/raises a shield/counterattacks. Enabled by default so unattended AI players survive;
 * a caller can explicitly disable it with {@code self_protect enabled=false}.
 */
public final class SelfProtect {
    private static volatile boolean enabled = true;
    private static volatile boolean shieldHeld;
    private static final long COOLDOWN_MS = 1200;
    private static volatile long lastTrigger;

    private SelfProtect() {
    }

    public static boolean enabled() {
        return enabled;
    }

    public static com.google.gson.JsonObject set(boolean on) {
        enabled = on;
        com.google.gson.JsonObject o = Json.ok();
        o.addProperty("enabled", on);
        return o;
    }

    /** Called every client tick: react to a nearby creeper before it explodes, not after. */
    public static void tick(LocalPlayer player) {
        if (!enabled || player == null || !player.isAlive()) return;
        // Falling has priority over creeper/shield logic.
        AutoMlg.tick(player);
        // Do not use path reachability here: a creeper behind a wall / on a ledge can still
        // damage the player, and the old filter made self-protect completely miss it.
        List<Entity> list = player.level().getEntities(player, player.getBoundingBox().inflate(10),
                e -> e instanceof Creeper && e.isAlive());
        if (list.isEmpty()) {
            if (shieldHeld) {
                shieldHeld = false;
                CombatUtil.releaseUse(player);
                EventPush.pushCombat("self-protect: creeper gone, shield lowered");
            }
            return;
        }
        Entity creeper = list.get(0);
        double best = player.distanceToSqr(creeper);
        for (Entity e : list) {
            double d = player.distanceToSqr(e);
            if (d < best) {
                best = d;
                creeper = e;
            }
        }
        Jobs jobs = BridgeRuntime.jobs;
        // Shield is useful, but standing still against a creeper is still fatal if the shield
        // is low, angled wrong, or the creeper is already close. Keep the shield up AND flee.
        if (CombatUtil.hasShield(player)) {
            boolean wasHeld = shieldHeld;
            CombatUtil.face(player, creeper);
            CombatUtil.shieldUp(player);
            shieldHeld = true;
            if (!wasHeld) {
                EventPush.pushCombat("self-protect: creeper nearby, shield raised + fleeing");
            }
            ensureEscape(jobs);
            return;
        }
        ensureEscape(jobs);
    }

    private static void ensureEscape(Jobs jobs) {
        if (jobs == null) return;
        for (Jobs.Job active : jobs.active()) {
            if (active.tool.equals("escape")) return;
        }
        // Do not cancel every job: craft/smelt/inventory jobs are stationary and must survive
        // a creeper scare (they are not driving the escape controls).
        cancelJobsExcept(jobs, "craft", "smelt", "inventory");
        // threshold 1 means: keep fleeing until no hostile (including this creeper) is within
        // 10 blocks. EscapeJob(5) used to stop immediately when only one creeper was present.
        jobs.create("escape", 120, new EscapeJob(1));
        EventPush.pushCombat("self-protect: creeper nearby, fleeing");
    }

    /** Cancel everything that could fight the escape/counterattack, preserving production jobs. */
    private static void cancelJobsExcept(Jobs jobs, String... protectedTools) {
        java.util.Set<String> keep = java.util.Set.of(protectedTools);
        for (Jobs.Job active : jobs.active()) {
            if (keep.contains(active.tool)) continue;
            jobs.cancel(active.id);
        }
    }

    /** Called from the client tick when health drops. */
    public static void onDamage(LocalPlayer player, Entity source) {
        if (!enabled || player == null || !player.isAlive() || !(source instanceof Enemy)) return;
        long now = System.currentTimeMillis();
        if (now - lastTrigger < COOLDOWN_MS) return;
        Jobs jobs = BridgeRuntime.jobs;
        if (jobs != null) {
            for (Jobs.Job active : jobs.active()) {
                String tool = active.tool;
                // Close-range attacks and escapes are never interrupted. A far/remote attack IS
                // interruptible by self-protection.
                if (tool.equals("kill_target_close") || tool.equals("escape")) {
                    return;
                }
            }
        }
        if (source instanceof Creeper || nearCreeper(player)) {
            lastTrigger = now;
            if (CombatUtil.hasShield(player)) {
                CombatUtil.shieldUp(player);
                EventPush.pushCombat("self-protect: creeper detected, shield raised + fleeing");
            }
            ensureEscape(jobs);
            return;
        }
        if (jobs != null) {
            lastTrigger = now;
            cancelJobsExcept(jobs, "craft", "smelt", "inventory");
            jobs.create("kill_target_close", 120, new KillTargetCloseJob("", 16.0, source.getId()));
            EventPush.pushCombat("self-protect: counterattacking " + source.getName().getString());
        }
    }

    private static boolean nearCreeper(LocalPlayer player) {
        List<Entity> list = player.level().getEntities(player, player.getBoundingBox().inflate(10),
                e -> e instanceof Creeper && e.isAlive());
        return !list.isEmpty();
    }
}
