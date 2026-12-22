package dev.mcp.bridge;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.LivingEntity;

/**
 * Data-driven combat job.
 *
 * <p>The AI supplies a small state machine instead of a fixed Java routine. A state has semantic
 * actions (face/shield/unshield/move/retreat/attack/wait/select) and event transitions
 * (target_dead/shield_hit/target_attacking/distance_lt/.../action_done/timeout). This is the
 * programming surface for species-specific behaviour: the interpreter only knows semantics, not
 * "ravager" or "naga".</p>
 */
public final class CombatBehaviorJob implements Jobs.TickTask {
    private final JsonObject spec;
    private final JsonObject states;
    private final String initialState;
    private String stateName;
    private JsonArray actions;
    private int[] actionTicks;
    private int[] actionCounts;
    private int stateTicks;
    private float stateHealth;
    private Entity target;
    private String weapon;
    private int slot = -1;
    private int attacks;
    private int rangedShots;
    private int deflects;
    private boolean eating;
    private int eatTicks;
    private int foodsEaten;
    private int eatFoodBefore;
    private boolean targetSeen;
    private boolean rangedUsing;
    private int rangedTicks;
    private int rangedSlot = -1;
    private int rangedCharge = 20;
    private double rangedAimOffset;
    private String outcome;

    public CombatBehaviorJob(JsonObject spec) {
        this.spec = spec == null ? new JsonObject() : spec;
        this.states = Json.sub(this.spec, "states");
        this.initialState = Json.str(this.spec, "initial", "guard");
        this.weapon = Json.str(this.spec, "weapon", "auto");
    }

    @Override
    public void start(Jobs.Job job) {
        Minecraft mc = Minecraft.getInstance();
        LocalPlayer p = mc.player;
        if (p == null) {
            job.fail(Errors.DISCONNECTED, "player is not in a world");
            return;
        }
        if (states == null || !states.has(initialState) || !states.get(initialState).isJsonObject()) {
            job.fail(Errors.BLOCKED, "spec.states must contain the initial state: " + initialState);
            return;
        }
        JsonObject targetSpec = Json.sub(spec, "target");
        String mode = Json.str(targetSpec, "mode", "nearest");
        int id = Json.i(targetSpec, "entityId", -1);
        if (id > 0) {
            target = CombatUtil.findEntityById(p, id, Json.d(targetSpec, "radius", 64.0));
        } else if ("nearest".equals(mode)) {
            target = CombatUtil.nearestEnemy(p, Json.d(targetSpec, "radius", 16.0),
                    Json.d(targetSpec, "vertical", 8.0));
        }
        if (target == null) {
            job.fail(Errors.ENTITY_NOT_FOUND, "combat_job found no target");
            return;
        }
        CombatUtil.equipShield(p);
        slot = CombatUtil.findMelee(p, weapon);
        if (slot < 0) {
            job.fail(Errors.BLOCKED, "no usable melee weapon");
            return;
        }
        Actions.selectSlot(p, slot);
        CombatUtil.face(p, target);
        targetSeen = true;
        enterState(job, initialState, p);
        job.metric("target", target.getName().getString());
        job.metric("targetId", target.getId());
        job.metric("behavior", initialState);
        job.metric("phase", stateName);
    }

    @Override
    public void tick(Jobs.Job job) {
        LocalPlayer p = Minecraft.getInstance().player;
        if (p == null) {
            finish(job, "disconnected", false);
            return;
        }
        if (!p.isAlive() || p.getHealth() <= 0) {
            outcome = "player_died";
            finish(job, outcome, false);
            return;
        }
        if (target == null || !target.isAlive()) {
            outcome = "target_killed";
            finish(job, outcome, true);
            return;
        }
        if (stateName == null) {
            outcome = "state_missing";
            finish(job, outcome, false);
            return;
        }
        if ("done".equals(stateName)) {
            outcome = "completed";
            finish(job, outcome, true);
            return;
        }
        if ("fail".equals(stateName)) {
            outcome = "state_failed";
            finish(job, outcome, false);
            return;
        }
        JsonObject state = stateObj(stateName);
        if (state == null) {
            outcome = "unknown_state";
            finish(job, outcome, false);
            return;
        }
        stateTicks++;
        JsonArray stateActions = state.has("actions") && state.get("actions").isJsonArray()
                ? state.getAsJsonArray("actions")
                : new JsonArray();
        boolean allDone = true;
        for (int i = 0; i < stateActions.size(); i++) {
            if (!stateActions.get(i).isJsonObject()) continue;
            JsonObject action = stateActions.get(i).getAsJsonObject();
            int status = runAction(p, job, action, i);
            if (status < 0) {
                outcome = "action_failed";
                finish(job, outcome, false);
                return;
            }
            if (status == 0) {
                allDone = false;
                break;
            }
        }
        job.metric("phase", stateName);
        job.metric("behaviorTicks", stateTicks);

        // Events are evaluated after the state's actions. First match wins.
        JsonObject on = Json.sub(state, "on");
        if (on != null) {
            for (var entry : on.entrySet()) {
                if (event(p, job, entry.getKey(), stateActions, allDone)) {
                    String next = entry.getValue().isJsonPrimitive() ? entry.getValue().getAsString() : null;
                    if (next == null || next.isBlank()) continue;
                    enterState(job, next, p);
                    return;
                }
            }
        }
        JsonObject timeout = Json.sub(state, "timeout");
        if (timeout != null && stateTicks >= Json.i(timeout, "ticks", 40)) {
            String next = Json.str(timeout, "to", "done");
            enterState(job, next, p);
        }
    }

    private JsonArray stateActions(String name) {
        JsonObject state = stateObj(name);
        if (state == null || !state.has("actions") || !state.get("actions").isJsonArray()) {
            return new JsonArray();
        }
        return state.getAsJsonArray("actions");
    }

    private JsonObject stateObj(String name) {
        JsonElement e = name == null ? null : states.get(name);
        return e != null && e.isJsonObject() ? e.getAsJsonObject() : null;
    }

    private void enterState(Jobs.Job job, String next, LocalPlayer p) {
        cancelRanged(p);
        if (eating) {
            eating = false;
            CombatUtil.releaseUse(p);
        }
        if (next == null || "done".equals(next) || "fail".equals(next)) {
            stateName = next;
            return;
        }
        if (!states.has(next) || !states.get(next).isJsonObject()) {
            stateName = "fail";
            return;
        }
        stateName = next;
        stateTicks = 0;
        stateHealth = p.getHealth();
        actions = stateActions(next);
        actionTicks = new int[actions.size()];
        actionCounts = new int[actions.size()];
        CombatUtil.face(p, target);
        job.metric("behavior", next);
        job.metric("phase", next);
    }

    /** 1 = success, 0 = running, -1 = failed. */
    private int runAction(LocalPlayer p, Jobs.Job job, JsonObject a, int index) {
        String op = Json.str(a, "op", "").toLowerCase();
        if (index >= actionTicks.length) return -1;
        switch (op) {
            case "face" -> {
                // While a bow is being drawn, CombatUtil.aimRanged owns the pitch. Running face
                // here would overwrite the ballistic elevation with a straight-at-target pitch.
                if (!rangedUsing) CombatUtil.face(p, target);
                return 1;
            }
            case "shield" -> {
                CombatUtil.shieldUp(p);
                return 1;
            }
            case "unshield" -> {
                CombatUtil.releaseUse(p);
                return 1;
            }
            case "select" -> {
                int wanted = CombatUtil.findMelee(p, Json.str(a, "weapon", weapon));
                if (wanted < 0) return -1;
                Actions.selectSlot(p, wanted);
                return 1;
            }
            case "wait" -> {
                actionTicks[index]++;
                return actionTicks[index] >= Json.i(a, "ticks", 10) ? 1 : 0;
            }
            case "deflect", "deflect_pearl", "parry_pearl" -> {                int max = Json.i(a, "max", 100);
                if (actionCounts[index] >= max) return 1;
                double radius = Json.d(a, "radius", 6.0);
                Entity pearl = findPearl(p, radius);
                if (pearl == null) {
                    CombatUtil.face(p, target);
                    if (CombatUtil.hasShield(p)) CombatUtil.shieldUp(p);
                    return 0;
                }
                if (p.distanceTo(pearl) > Json.d(a, "reach", 3.5)) {
                    CombatUtil.face(p, target);
                    if (CombatUtil.hasShield(p)) CombatUtil.shieldUp(p);
                    CombatUtil.moveToward(p, pearl, true);
                    return 0;
                }
                // LichBolt.hurt() redirects the pearl along the attacker's look angle, so face the
                // Lich before hitting the pearl; the reflected bolt then travels back at the boss.
                CombatUtil.face(p, target);
                CombatUtil.syncRotation(p);
                if (slot >= 0) Actions.selectSlot(p, slot);
                CombatUtil.deflectProjectile(p, pearl);
                deflects++;
                actionCounts[index]++;
                job.metric("deflects", deflects);
                return actionCounts[index] >= max ? 1 : 0;
            }
            case "eat", "use_food" -> {
                int max = Json.i(a, "max", 1);
                if (actionCounts[index] >= max) return 1;
                int food = findFood(p);
                if (food < 0) return -1;
                if (p.getFoodData().getFoodLevel() >= 20) {
                    actionCounts[index]++;
                    return 1;
                }
                if (food < 9) Actions.selectSlot(p, food);
                if (!eating) {
                    CombatUtil.releaseUse(p);
                    Minecraft.getInstance().options.keyUse.setDown(true);
                    Minecraft.getInstance().gameMode.useItem(p, net.minecraft.world.InteractionHand.MAIN_HAND);
                    p.startUsingItem(net.minecraft.world.InteractionHand.MAIN_HAND);
                    eatFoodBefore = p.getFoodData().getFoodLevel();
                    eating = true;
                    eatTicks = 0;
                    return 0;
                }
                Minecraft.getInstance().options.keyUse.setDown(true);
                eatTicks++;
                if (!p.isUsingItem() && eatTicks < 60) {
                    Minecraft.getInstance().gameMode.useItem(p, net.minecraft.world.InteractionHand.MAIN_HAND);
                }
                if (p.getFoodData().getFoodLevel() <= eatFoodBefore && eatTicks < 60) return 0;
                eating = false;
                CombatUtil.releaseUse(p);
                actionCounts[index]++;
                foodsEaten++;
                job.metric("foodEaten", foodsEaten);
                return actionCounts[index] >= max ? 1 : 0;
            }
            case "shoot", "ranged" -> {                int max = Json.i(a, "max", 1);
                if (actionCounts[index] >= max) return 1;
                if (!CombatUtil.canShoot(p, target)) {
                    CombatUtil.face(p, target);
                    CombatUtil.moveToward(p, target, false);
                    return 0;
                }
                if (p.distanceTo(target) > 48.0) {
                    CombatUtil.face(p, target);
                    CombatUtil.moveToward(p, target, true);
                    return 0;
                }
                int wanted = CombatUtil.findRanged(p, Json.str(a, "weapon", weapon));
                if (wanted < 0) return -1;
                if (wanted < 9) Actions.selectSlot(p, wanted);
                rangedSlot = wanted;
                rangedCharge = Json.i(a, "chargeTicks", 20);
                if (!rangedUsing) {
                    if (CombatUtil.arrows(p) <= 0) return -1;
                    rangedAimOffset = Json.d(a, "aimOffset", 0.0);
                    CombatUtil.aimRanged(p, target, rangedAimOffset);
                    job.metric("aimPitch", MathUtil.round2(p.getXRot()));
                    CombatUtil.mouseRightClick(true);
                    Minecraft.getInstance().options.keyUse.setDown(true);
                    CombatUtil.playerUse();
                    CombatUtil.sendUsePacket(p);
                    p.swing(net.minecraft.world.InteractionHand.MAIN_HAND);
                    rangedUsing = true;
                    rangedTicks = 0;
                    return 0;
                }
                // Re-solve the arc while drawing; the target may move and the face() action is
                // intentionally suppressed during the draw.
                CombatUtil.aimRanged(p, target, rangedAimOffset);
                job.metric("aimPitch", MathUtil.round2(p.getXRot()));
                Minecraft.getInstance().options.keyUse.setDown(true);
                rangedTicks++;
                if (rangedTicks < rangedCharge) return 0;
                CombatUtil.mouseRightClick(false);
                Minecraft.getInstance().options.keyUse.setDown(false);
                CombatUtil.sendReleasePacket(p);
                CombatUtil.releaseUse(p);
                rangedUsing = false;
                attacks++;
                rangedShots++;
                actionCounts[index]++;
                job.metric("attacks", attacks);
                job.metric("rangedShots", rangedShots);
                return actionCounts[index] >= max ? 1 : 0;
            }
            case "move" -> {
                double range = Json.d(a, "range", 3.0);
                if (p.distanceTo(target) <= range) return 1;
                CombatUtil.moveToward(p, target, Json.b(a, "sprint", true));
                return 0;
            }
            case "retreat" -> {
                double range = Json.d(a, "range", 6.0);
                if (p.distanceTo(target) >= range) return 1;
                CombatUtil.moveAway(p, target);
                return 0;
            }
            case "attack" -> {
                int max = Json.i(a, "max", 1);
                double range = Json.d(a, "range", 3.8);
                if (actionCounts[index] >= max) return 1;
                if (p.distanceTo(target) > range) {
                    CombatUtil.moveToward(p, target, true);
                    return 0;
                }
                if (p.getAttackStrengthScale(0.5f) < 0.95f) return 0;
                if (!CombatUtil.usableWeapon(p.getInventory().getItem(p.getInventory().selected))) {
                    return -1;
                }
                CombatUtil.attack(p, target);
                attacks++;
                actionCounts[index]++;
                job.metric("attacks", attacks);
                return actionCounts[index] >= max ? 1 : 0;
            }
            default -> {
                return -1;
            }
        }
    }

    private int findFood(LocalPlayer p) {
        for (int i = 0; i < 36; i++) {
            var stack = p.getInventory().getItem(i);
            if (!stack.isEmpty() && stack.has(net.minecraft.core.component.DataComponents.FOOD)) return i;
        }
        return -1;
    }

    private Entity findPearl(LocalPlayer p, double radius) {
        Entity best = null;
        double bestD = Double.MAX_VALUE;
        for (Entity e : p.level().getEntities(p, p.getBoundingBox().inflate(radius))) {
            if (!e.isAlive() || !isPearlLike(e)) continue;
            double d = p.distanceToSqr(e);
            if (d < bestD) {
                bestD = d;
                best = e;
            }
        }
        return best;
    }

    private boolean isPearlLike(Entity e) {
        if (e instanceof net.minecraft.world.entity.projectile.ThrownEnderpearl) return true;
        String id = e.getType().toString().toLowerCase(java.util.Locale.ROOT);
        return id.contains("lich_bolt") || id.contains("ender_pearl") || id.contains("pearl");
    }

    private int shieldStrength(Entity e) {
        if (e == null) return -1;
        try {
            java.lang.reflect.Method m = e.getClass().getMethod("getShieldStrength");
            Object v = m.invoke(e);
            return v instanceof Number n ? n.intValue() : -1;
        } catch (Throwable ignored) {
            return -1;
        }
    }

    private boolean event(LocalPlayer p, Jobs.Job job, String name, JsonArray stateActions, boolean allDone) {
        String n = name == null ? "" : name.toLowerCase();
        switch (n) {
            case "always":
                return true;
            case "target_dead":
                return target == null || !target.isAlive();
            case "target_attacking":
                return CombatUtil.targetAttacking(target);
            case "action_done":
                return allDone;
            case "shield_hit":
            case "hurt": {
                if (CombatUtil.tookHit(p, stateHealth)) {
                    stateHealth = p.getHealth();
                    return true;
                }
                return false;
            }
            case "shield_up":
                return p.isBlocking();
            case "shield_lte":
            case "boss_shield_lte": {
                JsonObject ev = eventObj(stateName, name);
                int s = shieldStrength(target);
                return s >= 0 && s <= Json.i(ev, "value", 0);
            }
            case "distance_lt":
            case "distance_lte":
            case "distance_gt":
            case "distance_gte": {
                JsonObject ev = eventObj(stateName, name);
                double v = Json.d(ev, "value", 3.0);
                double d = p.distanceTo(target);
                if (n.endsWith("_lt")) return d < v;
                if (n.endsWith("_lte")) return d <= v;
                if (n.endsWith("_gt")) return d > v;
                return d >= v;
            }
            case "health_lt":
            case "health_lte":
            case "health_gt":
            case "health_gte": {
                JsonObject ev = eventObj(stateName, name);
                double v = Json.d(ev, "value", 8.0);
                float h = p.getHealth();
                if (n.endsWith("_lt")) return h < v;
                if (n.endsWith("_lte")) return h <= v;
                if (n.endsWith("_gt")) return h > v;
                return h >= v;
            }
            case "other_enemies_lte": {
                JsonObject ev = eventObj(stateName, name);
                return CombatUtil.countOtherEnemies(p, Json.d(ev, "radius", 6.0), target)
                        <= Json.i(ev, "value", 0);
            }
            case "ticks_gte": {
                JsonObject ev = eventObj(stateName, name);
                return stateTicks >= Json.i(ev, "value", 20);
            }
            default:
                return false;
        }
    }

    /**
     * Event arguments may be supplied as {@code "on": {"distance_lt": {"value": 3, "to": "counter"}}}
     * or as a compact {@code "on": {"distance_lt": "counter"}}. This helper reads the structured
     * form from the current state's "when" object, with a fallback to the compact form.
     */
    private JsonObject eventObj(String state, String event) {
        JsonObject s = stateObj(state);
        JsonObject when = Json.sub(s, "when");
        JsonObject e = Json.sub(when, event);
        return e;
    }

    private void finish(Jobs.Job job, String outcome, boolean success) {
        LocalPlayer p = Minecraft.getInstance().player;
        cancelRanged(p);
        CombatUtil.stopMove();
        CombatUtil.releaseUse(p);
        JsonObject o = CombatUtil.baseResult(outcome, p);
        o.addProperty("attacks", attacks);
        o.addProperty("rangedShots", rangedShots);
        o.addProperty("deflects", deflects);
        o.addProperty("foodEaten", foodsEaten);
        o.addProperty("behaviorState", stateName);
        o.addProperty("behaviorTicks", stateTicks);
        o.addProperty("targetId", target == null ? -1 : target.getId());
        o.addProperty("targetName", target == null ? "" : target.getName().getString());
        if (success) {
            job.succeed(o);
        } else {
            job.fail("behavior_" + outcome, outcome);
        }
    }

    private void cancelRanged(LocalPlayer p) {
        if (!rangedUsing) return;
        rangedUsing = false;
        CombatUtil.mouseRightClick(false);
        Minecraft.getInstance().options.keyUse.setDown(false);
        if (p != null) {
            CombatUtil.sendReleasePacket(p);
            CombatUtil.releaseUse(p);
        }
    }

    @Override
    public void cancel(Jobs.Job job) {
        cancelRanged(Minecraft.getInstance().player);
        CombatUtil.stopMove();
        CombatUtil.releaseUse(Minecraft.getInstance().player);
    }
}
