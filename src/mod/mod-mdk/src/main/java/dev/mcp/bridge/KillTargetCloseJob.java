package dev.mcp.bridge;

import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.item.ItemStack;

/**
 * Ph8: close-range kill job.
 *
 * <p>Targets an Enemy within 16 blocks, walks to it with real movement keys, raises the offhand
 * shield between attacks, and attacks with the requested/available melee weapon. It fails if the
 * player dies, the target dies, or no successful hit lands for 10 seconds. The result always carries
 * health + armor durability.</p>
 */
public final class KillTargetCloseJob implements Jobs.TickTask {
    private final String requestedWeapon;
    private final double searchRadius;
    private final int forcedTargetId;
    private final boolean rangedFallback;
    private KillTargetFarJob rangedJob;
    private int slot = -1;
    private Entity target;
    private int attacks;
    private int hits;
    private int ticks;
    private int noHitTicks;
    private int lastTargetHealth = -1;
    private long startedAt;
    private long lastAttackAt;
    private long lastHitAt;
    private boolean pendingHit;
    private boolean shieldWait;
    private boolean shieldArmed;
    private float shieldHealth;
    private int shieldTicks;
    private int counterHits;
    private int counterGrace;
    private int aggressionTicks;
    private boolean bossTarget;
    private String outcome;
    private String reason;

    public KillTargetCloseJob(String requestedWeapon) {
        this(requestedWeapon, 16.0, -1);
    }

    public KillTargetCloseJob(String requestedWeapon, double searchRadius) {
        this(requestedWeapon, searchRadius, -1);
    }

    public KillTargetCloseJob(String requestedWeapon, double searchRadius, int forcedTargetId) {
        this(requestedWeapon, searchRadius, forcedTargetId, false);
    }

    public KillTargetCloseJob(String requestedWeapon, double searchRadius, int forcedTargetId, boolean rangedFallback) {
        this.requestedWeapon = requestedWeapon == null ? "" : requestedWeapon;
        this.searchRadius = searchRadius;
        this.forcedTargetId = forcedTargetId;
        this.rangedFallback = rangedFallback;
    }

    @Override
    public void start(Jobs.Job job) {
        Minecraft mc = Minecraft.getInstance();
        LocalPlayer p = mc.player;
        if (p == null) {
            job.fail(Errors.DISCONNECTED, "player is not in a world");
            return;
        }
        startedAt = System.currentTimeMillis();
        lastHitAt = startedAt;
        CombatUtil.equipShield(p);
        shieldWait = CombatUtil.hasShield(p);
        shieldHealth = p.getHealth();
        slot = CombatUtil.findMelee(p, requestedWeapon);
        if (slot < 0 && !rangedFallback) {
            EventPush.pushCombat("melee weapon not found: " + requestedWeapon);
            job.fail(Errors.BLOCKED, "no usable melee weapon in the inventory");
            return;
        }
        if (slot >= 0) {
            ItemStack weapon = p.getInventory().getItem(slot);
            if (!CombatUtil.usableWeapon(weapon)) {
                EventPush.pushCombat("melee weapon unusable: " + weapon.getItem());
                job.fail(Errors.TOOL_BROKEN, "the selected melee weapon is broken");
                return;
            }
        }
        if (slot < 0) {
            // No melee weapon, but the caller explicitly allowed ranged fallback.
            int rangedSlot = CombatUtil.findRanged(p, "");
            if (rangedSlot < 0) {
                job.fail(Errors.BLOCKED, "no usable melee/ranged weapon in the inventory");
                return;
            }
            target = forcedTargetId >= 0
                    ? CombatUtil.findEntityById(p, forcedTargetId, 64.0)
                    : CombatUtil.nearestRangedEnemy(p, 64.0, 24.0);
            if (target == null) {
                job.fail(Errors.ENTITY_NOT_FOUND, "no visible Enemy within 64 blocks");
                return;
            }
            rangedJob = new KillTargetFarJob("", 64.0, 0.0, target.getId());
            rangedJob.start(job);
            return;
        }
        target = forcedTargetId >= 0
                ? CombatUtil.findEntityById(p, forcedTargetId, searchRadius)
                : CombatUtil.nearestEnemy(p, searchRadius, 6.0);
        // Ranged fallback is only for an enemy outside walkable range but inside a clear
        // projectile line. It never fires through a wall.
        if (target == null && rangedFallback) {
            int rangedSlot = CombatUtil.findRanged(p, "");
            if (rangedSlot >= 0) {
                target = CombatUtil.nearestRangedEnemy(p, 64.0, 24.0);
                if (target != null) {
                    rangedJob = new KillTargetFarJob("", 64.0, 0.0, target.getId());
                    rangedJob.start(job);
                    return;
                }
            }
        }
        if (target != null && rangedFallback && !PathReachability.reachable(p, target, 15)) {
            int rangedSlot = CombatUtil.findRanged(p, "");
            if (rangedSlot >= 0 && CombatUtil.canShoot(p, target)) {
                rangedJob = new KillTargetFarJob("", 64.0, 0.0, target.getId());
                rangedJob.start(job);
                return;
            }
        }
        if (target == null) {
            job.fail(Errors.ENTITY_NOT_FOUND, "no Enemy within " + searchRadius + " blocks");
            return;
        }
        lastTargetHealth = Math.round(((LivingEntity) target).getHealth());
        bossTarget = ((LivingEntity) target).getMaxHealth() >= 100.0f;
        // Face the target immediately when the job starts, before any chase input.
        CombatUtil.face(p, target);
        if (slot >= 0 && slot < 9) Actions.selectSlot(p, slot);
        job.metric("target", target.getName().getString());
        job.metric("targetId", target.getId());
        job.metric("targetDy", MathUtil.round2(target.getY() - p.getY()));
        job.metric("weapon", slot < 0 ? "ranged" : p.getInventory().getItem(slot).getItem().toString());
        job.metric("rangedFallback", rangedJob != null);
        job.metric("phase", "chase");
    }

    @Override
    public void tick(Jobs.Job job) {
        Minecraft mc = Minecraft.getInstance();
        LocalPlayer p = mc.player;
        if (p == null) {
            finish(job, "disconnected");
            return;
        }
        ticks++;
        long now = System.currentTimeMillis();
        if (rangedJob != null) {
            rangedJob.tick(job);
            return;
        }
        if (!p.isAlive() || p.getHealth() <= 0) {
            finish(job, "player_died");
            return;
        }
        if (target == null || !target.isAlive()) {
            finish(job, "target_killed");
            return;
        }
        // Confirm the previous swing actually removed health.
        if (pendingHit) {
            int hp = Math.round(((LivingEntity) target).getHealth());
            if (hp < lastTargetHealth || !target.isAlive()) {
                hits++;
                lastHitAt = now;
                noHitTicks = 0;
            }
            lastTargetHealth = hp;
            pendingHit = false;
        }
        noHitTicks++;
        if (!bossTarget && attacks > 0 && (noHitTicks >= 200 || now - lastHitAt > 10_000L)) {
            outcome = "no_hit_timeout";
            reason = "no successful hit for 10s";
            finish(job, outcome);
            return;
        }
        if (ticks > 20 * 180) {
            finish(job, "timeout");
            return;
        }
        double dist = p.distanceTo(target);
        if (aggressionTicks > 0) {
            if (CombatUtil.countOtherEnemies(p, 6.0, target) > 0) {
                aggressionTicks = 0;
                shieldWait = true;
                shieldArmed = false;
                job.metric("phase", "shield_group");
            } else {
                aggressionTicks--;
                CombatUtil.releaseUse(p);
                CombatUtil.face(p, target);
                if (aggressionTicks <= 0) {
                    shieldWait = true;
                    shieldArmed = false;
                }
                if (dist > (bossTarget ? 3.8 : 3.0)) {
                    CombatUtil.moveToward(p, target, true);
                    job.metric("phase", "aggressive_close");
                    return;
                }
                if (p.getAttackStrengthScale(0.5f) < 0.95f) {
                    job.metric("phase", "aggressive_wait");
                    return;
                }
                if (!CombatUtil.usableWeapon(p.getInventory().getItem(slot))) {
                    job.fail(Errors.TOOL_BROKEN, "melee weapon broke during combat");
                    return;
                }
                CombatUtil.attack(p, target);
                attacks++;
                lastAttackAt = System.currentTimeMillis();
                pendingHit = true;
                if (aggressionTicks <= 0) {
                    shieldWait = true;
                    shieldArmed = false;
                }
                job.metric("attacks", attacks);
                job.metric("phase", "aggressive_attack");
                return;
            }
        }
        if (dist > (bossTarget ? 3.8 : 3.0)) {
            CombatUtil.face(p, target);
            // Shield only near the target; holding it during a long chase halves movement speed
            // and lets a fast boss kite forever. Drop it to close the distance, then raise it.
            if (CombatUtil.hasShield(p) && dist <= 4.0) {
                CombatUtil.shieldUp(p);
            } else {
                CombatUtil.releaseUse(p);
            }
            CombatUtil.moveToward(p, target, true);
            job.metric("phase", "chase");
            job.metric("distance", MathUtil.round2(dist));
            job.metric("dy", MathUtil.round2(target.getY() - p.getY()));
            return;
        }
        CombatUtil.stopMove();
        CombatUtil.face(p, target);
        boolean hasShield = CombatUtil.hasShield(p);
        if (hasShield && shieldWait) {
            // Tank the incoming hit on the shield first, then counter. Do not count the
            // hurtTime left over from the previous exchange; wait until the player is neutral,
            // raise the shield, then wait for a genuinely new hit.
            CombatUtil.shieldUp(p);
            if (!shieldArmed) {
                if (p.hurtTime > 0) {
                    job.metric("phase", "shield_recover");
                    return;
                }
                shieldArmed = true;
                shieldHealth = p.getHealth();
                shieldTicks = 0;
                job.metric("phase", "shield_wait");
                return;
            }
            shieldTicks++;
            if (!CombatUtil.tookHit(p, shieldHealth) && shieldTicks < 20) {
                job.metric("phase", "shield_wait");
                job.metric("shieldTicks", shieldTicks);
                return;
            }
            CombatUtil.releaseUse(p);
            shieldWait = false;
            shieldArmed = false;
            shieldTicks = 0;
            counterHits = 3;
            counterGrace = 8;
            if (CombatUtil.countOtherEnemies(p, 6.0, target) == 0 && p.getHealth() >= 10.0f) {
                aggressionTicks = 20;
                job.metric("aggression", "solo");
            } else {
                aggressionTicks = 0;
            }
            job.metric("phase", "counter");
        }
        if (counterGrace > 0) counterGrace--;
        // If the target starts another swing during our counter burst, stop trading and block.
        if (hasShield && counterHits > 0 && counterGrace <= 0 && CombatUtil.targetAttacking(target)) {
            CombatUtil.shieldUp(p);
            shieldWait = true;
            shieldArmed = false;
            shieldTicks = 0;
            counterHits = 0;
            job.metric("phase", "shield_reaction");
            return;
        }
        float cooldown = p.getAttackStrengthScale(0.5f);
        if (cooldown < 0.95f) {
            return;
        }
        if (!CombatUtil.usableWeapon(p.getInventory().getItem(slot))) {
            EventPush.pushCombat("melee weapon broke during combat");
            job.fail(Errors.TOOL_BROKEN, "melee weapon broke during combat");
            return;
        }
        CombatUtil.releaseUse(p);
        CombatUtil.attack(p, target);
        attacks++;
        lastAttackAt = System.currentTimeMillis();
        pendingHit = true;
        if (hasShield) {
            counterHits--;
            if (counterHits <= 0) {
                shieldWait = true;
                shieldArmed = false;
                shieldHealth = p.getHealth();
            }
        }
        job.metric("attacks", attacks);
        job.metric("hits", hits);
        job.metric("phase", "attacking");
    }

    private void finish(Jobs.Job job, String result) {
        CombatUtil.stopMove();
        CombatUtil.releaseUse(Minecraft.getInstance().player);
        JsonObject o = CombatUtil.baseResult(result, Minecraft.getInstance().player);
        o.addProperty("attacks", attacks);
        o.addProperty("hits", hits);
        o.addProperty("targetId", target == null ? -1 : target.getId());
        o.addProperty("targetName", target == null ? "" : target.getName().getString());
        if (reason != null) o.addProperty("reason", reason);
        o.addProperty("elapsedMs", System.currentTimeMillis() - startedAt);
        job.succeed(o);
    }

    @Override
    public void cancel(Jobs.Job job) {
        if (rangedJob != null) rangedJob.cancel(job);
        CombatUtil.stopMove();
        CombatUtil.releaseUse(Minecraft.getInstance().player);
    }
}

