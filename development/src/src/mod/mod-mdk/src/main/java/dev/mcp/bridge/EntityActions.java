package dev.mcp.bridge;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.item.ItemEntity;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.Vec3;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Entity-based actions that must NOT use mine_block: boats, minecarts, item frames, paintings and
 * armour stands are entities. break_entity attacks until the entity is removed and reports the drops;
 * collect_drops walks over nearby item entities until they are picked up.
 */
public final class EntityActions {
    private EntityActions() {
    }

    public static Jobs.Job breakEntity(JsonObject args) {
        Integer id = Json.iOrNull(args, "entityId");
        String uuid = Json.str(args, "uuid", null);
        String type = Json.str(args, "type", null);
        double radius = Json.d(args, "radius", 6.0);
        int timeout = MathUtil.clamp(Json.i(args, "timeoutSeconds", 60), 1, 600);
        return BridgeRuntime.jobs.create("break_entity", timeout, new BreakTask(id, uuid, type, radius));
    }

    public static Jobs.Job collectDrops(JsonObject args) {
        double radius = Json.d(args, "radius", 8.0);
        int timeout = MathUtil.clamp(Json.i(args, "timeoutSeconds", 60), 1, 600);
        return BridgeRuntime.jobs.create("collect_drops", timeout, new CollectTask(radius));
    }

    /**
     * M1: filtered pickup. Only item entities whose item id matches {@code item_id} are targeted;
     * other drops are left alone (incidental pickup while walking is unavoidable in vanilla).
     * The caller is expected to run the synchronous capacity/target preflight first.
     */
    public static Jobs.Job collectItem(JsonObject args) {
        String raw = Json.str(args, "item_id", null);
        if (raw == null || raw.isBlank()) {
            throw new Errors.BridgeException(Errors.INTERNAL, "item_id is required");
        }
        String itemId = raw.contains(":") ? raw : "minecraft:" + raw;
        net.minecraft.resources.ResourceLocation key = net.minecraft.resources.ResourceLocation.tryParse(itemId);
        Item item = key == null ? null : BuiltInRegistries.ITEM.get(key);
        if (item == null || item == net.minecraft.world.item.Items.AIR) {
            throw new Errors.BridgeException(Errors.INTERNAL, "unknown item: " + itemId);
        }
        double radius = MathUtil.clamp(Json.d(args, "radius", 8.0), 1.0, 16.0);
        int count = Json.i(args, "count", 0); // 0 = all currently visible
        int timeout = MathUtil.clamp(Json.i(args, "timeoutSeconds", 30), 1, 120);
        return BridgeRuntime.jobs.create("collect_item", timeout,
                new CollectItemTask(item, key.toString(), radius, Math.max(0, count)));
    }

    private static Entity find(ClientLevel level, LocalPlayer player, Integer id, String uuid, String type, double radius) {
        AABB box = player.getBoundingBox().inflate(Math.max(1.0, radius));
        for (Entity e : level.getEntities(player, box, candidate -> candidate != player)) {
            if (id != null && e.getId() == id) {
                return e;
            }
            if (uuid != null && e.getUUID().toString().equalsIgnoreCase(uuid)) {
                return e;
            }
            if (id == null && uuid == null && type != null
                    && BuiltInRegistries.ENTITY_TYPE.getKey(e.getType()).toString().equals(type)) {
                return e;
            }
        }
        return null;
    }

    private static final class BreakTask implements Jobs.TickTask {
        private final Integer id;
        private final String uuid;
        private final String type;
        private final double radius;
        private Entity target;
        private int hits;
        private int cooldown;
        private int ticks;
        private boolean broke;
        private String entityType;

        private BreakTask(Integer id, String uuid, String type, double radius) {
            this.id = id;
            this.uuid = uuid;
            this.type = type;
            this.radius = radius;
        }

        @Override
        public void start(Jobs.Job job) {
            job.metric("hits", 0);
            job.metric("total", 1);
        }

        @Override
        public void tick(Jobs.Job job) {
            Minecraft mc = Minecraft.getInstance();
            LocalPlayer player = mc.player;
            ClientLevel level = mc.level;
            if (player == null || level == null) {
                job.fail(Errors.DISCONNECTED, "player left the world");
                return;
            }
            if (target == null) {
                target = find(level, player, id, uuid, type, radius);
                if (target == null) {
                    job.fail(Errors.ENTITY_NOT_FOUND, "no matching entity within " + radius + " blocks");
                    return;
                }
                entityType = BuiltInRegistries.ENTITY_TYPE.getKey(target.getType()).toString();
                job.metric("entityType", entityType);
                job.metric("entityId", target.getId());
            }
            if (target.isRemoved() || !target.isAlive()) {
                finish(job, level, player);
                return;
            }
            ticks++;
            if (ticks > 900) {
                job.fail(Errors.TIMEOUT, "entity did not break within 900 ticks");
                return;
            }
            if (cooldown > 0) {
                cooldown--;
                return;
            }
            mc.gameMode.attack(player, target);
            player.swing(InteractionHand.MAIN_HAND);
            hits++;
            cooldown = 10;
            job.metric("hits", hits);
            if (target.isRemoved() || !target.isAlive()) {
                broke = true;
                finish(job, level, player);
            }
        }

        private void finish(Jobs.Job job, ClientLevel level, LocalPlayer player) {
            JsonArray drops = new JsonArray();
            AABB box = player.getBoundingBox().inflate(4.0);
            for (ItemEntity item : level.getEntitiesOfClass(ItemEntity.class, box)) {
                JsonObject o = new JsonObject();
                o.addProperty("item", BuiltInRegistries.ITEM.getKey(item.getItem().getItem()).toString());
                o.addProperty("count", item.getItem().getCount());
                o.add("pos", Json.intArray(item.blockPosition().getX(), item.blockPosition().getY(), item.blockPosition().getZ()));
                drops.add(o);
            }
            JsonObject r = new JsonObject();
            r.addProperty("entityType", entityType == null ? "?" : entityType);
            r.addProperty("hits", hits);
            r.addProperty("removed", true);
            r.add("drops", drops);
            job.succeed(r);
        }
    }

    private static final class CollectTask implements Jobs.TickTask {
        private final double radius;
        private int ticks;
        private int collected;
        private int initial;
        private int stuckTicks;
        private int noMoveTicks;
        private int belowTicks;
        private double lastDist = Double.MAX_VALUE;
        private double lastPlayerX = Double.NaN;
        private double lastPlayerY = Double.NaN;
        private double lastPlayerZ = Double.NaN;

        private CollectTask(double radius) {
            this.radius = radius;
        }

        @Override
        public void start(Jobs.Job job) {
            job.metric("collected", 0);
        }

        @Override
        public void tick(Jobs.Job job) {
            Minecraft mc = Minecraft.getInstance();
            LocalPlayer player = mc.player;
            ClientLevel level = mc.level;
            if (player == null || level == null) {
                job.fail(Errors.DISCONNECTED, "player left the world");
                return;
            }
            ticks++;
            if (ticks > 900) {
                job.fail(Errors.TIMEOUT, "drops were not collected within 900 ticks");
                return;
            }
            if (Double.isNaN(lastPlayerX)) {
                lastPlayerX = player.getX(); lastPlayerY = player.getY(); lastPlayerZ = player.getZ();
            }
            double playerMoved = Math.hypot(player.getX() - lastPlayerX, player.getZ() - lastPlayerZ);
            lastPlayerX = player.getX(); lastPlayerY = player.getY(); lastPlayerZ = player.getZ();
            noMoveTicks = playerMoved >= 0.20 ? 0 : noMoveTicks + 1;
            if (noMoveTicks > 60) {
                CombatUtil.stopMove();
                job.fail(Errors.NO_PROGRESS, "no significant player movement for 3s while collecting drops");
                return;
            }
            AABB box = player.getBoundingBox().inflate(Math.max(1.0, radius));
            List<ItemEntity> items = new ArrayList<>(level.getEntitiesOfClass(ItemEntity.class, box));
            if (initial == 0 && ticks == 1) {
                initial = items.size();
                job.metric("initial", initial);
            }
            if (items.isEmpty()) {
                // Everything in range is gone: that IS the pickup. Without this the last tick that saw
                // the item kept metrics.collected at its previous value (the result said 1, the metric 0).
                collected = Math.max(collected, initial);
                job.metric("collected", collected);
                succeed(job, "done");
                return;
            }
            ItemEntity nearest = items.get(0);
            double best = Double.MAX_VALUE;
            for (ItemEntity item : items) {
                double d = item.distanceToSqr(player);
                if (d < best) {
                    best = d;
                    nearest = item;
                }
            }
            double distance = Math.sqrt(best);
            if (distance < lastDist - 0.05) {
                stuckTicks = 0;
            } else {
                stuckTicks++;
            }
            lastDist = distance;
            // Give up quickly when the items are unreachable (behind a wall): the old 80-tick window
            // plus a jump every tick looked like the player was "jumping in place" for seconds.
            if (stuckTicks > 60) {
                CombatUtil.stopMove();
                job.fail(Errors.NO_PROGRESS, "drop target did not get closer for 3s; path is blocked");
                return;
            }
            Vec3 delta = nearest.position().subtract(player.position());
            double horizontal = Math.sqrt(delta.x * delta.x + delta.z * delta.z);
            // A drop one block under the feet is inside the floor and cannot be picked up by
            // jumping at the same spot. Step to the neighbouring cell first; pickup range is
            // measured from the player's bounding box, so being beside the hole often suffices.
            if (horizontal < 0.5 && delta.y < -0.5) {
                if (++belowTicks > 40) {
                    CombatUtil.stopMove();
                    attachTerrain(job);
                    job.fail(Errors.NO_PROGRESS, "drop is below pickup reach at "
                            + nearest.blockPosition().toShortString() + " after side-step attempts");
                    return;
                }
                double sx = player.getX() >= nearest.getX() ? 0.26 : -0.26;
                player.setDeltaMovement(sx, player.getDeltaMovement().y, 0.0);
                if (player.onGround() && belowTicks % 10 == 0 && !headBlocked(player, level)) {
                    player.jumpFromGround();
                }
                job.metric("stepAside", MathUtil.round2(sx));
                return;
            }
            belowTicks = 0;
            if (horizontal > 0.05) {
                double speed = 0.22;
                player.setDeltaMovement(delta.x / horizontal * speed, player.getDeltaMovement().y, delta.z / horizontal * speed);
                // Throttle jumps: at most once every 10 ticks, and only while actually making progress.
                if (player.horizontalCollision && player.onGround() && stuckTicks % 10 == 0 && !headBlocked(player, level)) {
                    player.jumpFromGround();
                }
            } else if (player.onGround() && Math.abs(delta.y) < 1.6 && stuckTicks % 10 == 0 && !headBlocked(player, level)) {
                // The item is straight above the player: hop to reach it.
                player.jumpFromGround();
            }
            collected = Math.max(0, initial - items.size());
            job.metric("collected", collected);
        }

        private void succeed(Jobs.Job job, String reason) {
            JsonObject r = new JsonObject();
            job.metric("collected", collected);
            r.addProperty("collected", collected);
            r.addProperty("ticks", ticks);
            r.addProperty("reason", reason);
            job.succeed(r);
        }
    }

    static String typeOf(Entity e) {
        return BuiltInRegistries.ENTITY_TYPE.getKey(e.getType()).toString().toLowerCase(Locale.ROOT);
    }

    /** A solid ceiling right above the jump arc: jumping is pointless and only looks like lag. */
    private static boolean headBlocked(LocalPlayer player, ClientLevel level) {
        BlockPos above = player.blockPosition().above(2);
        var state = level.getBlockState(above);
        return !state.isAir() && !state.getCollisionShape(level, above).isEmpty();
    }

    /** M1: pick up only one item id, with capacity checks and a partial-result path. */
    private static final class CollectItemTask implements Jobs.TickTask {
        private final Item item;
        private final String itemId;
        private final double radius;
        private final int requestedArg;
        private int requested;
        private int startInventory;
        private int initialTarget;
        private int collected;
        private int remaining;
        private int ticks;
        private int stuckTicks;
        private int noMoveTicks;
        private int freeSlotsBefore;
        private boolean pathing;
        private boolean pathStarted;
        private int pathTicks;
        private int pathStaleTicks;
        private int belowTicks;
        private double pathLastDist = Double.MAX_VALUE;
        private BlockPos pathGoal;
        private double lastDist = Double.MAX_VALUE;
        private double lastPlayerX = Double.NaN;
        private double lastPlayerY = Double.NaN;
        private double lastPlayerZ = Double.NaN;

        private CollectItemTask(Item item, String itemId, double radius, int requestedArg) {
            this.item = item;
            this.itemId = itemId;
            this.radius = radius;
            this.requestedArg = requestedArg;
        }

        @Override
        public void start(Jobs.Job job) {
            Minecraft mc = Minecraft.getInstance();
            LocalPlayer player = mc.player;
            ClientLevel level = mc.level;
            if (player == null || level == null) {
                job.fail(Errors.DISCONNECTED, "player left the world");
                return;
            }
            startInventory = countInventory(player);
            initialTarget = countTargets(level, player);
            requested = requestedArg > 0 ? requestedArg : initialTarget;
            freeSlotsBefore = InventoryService.freeSlots(player);
            job.metric("collected", 0);
            job.metric("remainingInRange", initialTarget);
            if (requested <= 0) {
                succeed(job, "no_target", player, false);
            }
        }

        @Override
        public void tick(Jobs.Job job) {
            Minecraft mc = Minecraft.getInstance();
            LocalPlayer player = mc.player;
            ClientLevel level = mc.level;
            if (player == null || level == null) {
                job.fail(Errors.DISCONNECTED, "player left the world");
                return;
            }
            ticks++;
            if (ticks > 900) {
                succeed(job, "timeout", player, false);
                return;
            }
            if (Double.isNaN(lastPlayerX)) {
                lastPlayerX = player.getX(); lastPlayerY = player.getY(); lastPlayerZ = player.getZ();
            }
            double playerMoved = Math.hypot(player.getX() - lastPlayerX, player.getZ() - lastPlayerZ);
            lastPlayerX = player.getX(); lastPlayerY = player.getY(); lastPlayerZ = player.getZ();
            noMoveTicks = playerMoved >= 0.20 ? 0 : noMoveTicks + 1;
            if (noMoveTicks > 60) {
                CombatUtil.stopMove();
                attachTerrain(job);
                job.fail(Errors.NO_PROGRESS, "no significant player movement for 3s while collecting " + itemId);
                return;
            }
            collected = Math.max(0, countInventory(player) - startInventory);
            List<ItemEntity> targets = targetItems(level, player);
            remaining = countItems(targets);
            job.metric("collected", collected);
            job.metric("remainingInRange", remaining);
            job.progress(Math.min(99, 5 + collected * 5));
            if (requested > 0 && collected >= requested) {
                succeed(job, "requested", player, false);
                return;
            }
            if (targets.isEmpty()) {
                succeed(job, collected > 0 ? "done" : "no_target", player, false);
                return;
            }
            if (!InventoryService.capacity(player, itemId, 1).get("canAccept").getAsBoolean()) {
                succeed(job, "inventory_full", player, true);
                return;
            }
            ItemEntity nearest = targets.get(0);
            double best = Double.MAX_VALUE;
            for (ItemEntity candidate : targets) {
                double d = candidate.distanceToSqr(player);
                if (d < best) {
                    best = d;
                    nearest = candidate;
                }
            }
            double distance = Math.sqrt(best);
            job.metric("distance", MathUtil.round2(distance));
            job.metric("pathing", pathing);

            // collect_item is self-contained pathing: start by finding a real route to the drop,
            // not by walking straight through walls/lava. Only the final <1.8 blocks use direct
            // movement (pickup radius); Baritone owns the rest of the approach.
            if (!pathing && distance > 1.8) {
                if (!BaritoneControl.isLoaded()) {
                    job.fail(Errors.NO_PATH, "collect_item needs Baritone pathfinding; no safe route can be proven");
                    return;
                }
                try {
                    BaritoneControl.configureForPathing();
                    BaritoneControl.start(nearest.getBlockX(), nearest.getBlockY(), nearest.getBlockZ(), 1);
                    pathing = true;
                    pathStarted = true;
                    pathTicks = 0;
                    pathStaleTicks = 0;
                    pathLastDist = distance;
                    pathGoal = nearest.blockPosition();
                } catch (Throwable e) {
                    job.fail(Errors.NO_PATH, "collect_item could not start pathfinding: " + e.getMessage());
                    return;
                }
            }

            if (pathing) {
                if (distance <= 1.8) {
                    BaritoneControl.cancel();
                    pathing = false;
                } else {
                    BaritoneControl.steer(nearest.getBlockX(), nearest.getBlockY(), nearest.getBlockZ());
                    MovementSafety.Risk risk = MovementSafety.checkAhead(player,
                            nearest.getX() - player.getX(), nearest.getZ() - player.getZ(), false);
                    if (risk != null) {
                        BaritoneControl.cancel();
                        CombatUtil.stopMove();
                        job.fail(risk.code, risk.message);
                        return;
                    }
                    BaritoneControl.Status path = BaritoneControl.status();
                    if (path.error != null) {
                        BaritoneControl.cancel();
                        attachTerrain(job);
                        job.fail(Errors.NO_PATH, "collect_item pathfinding failed: " + path.error);
                        return;
                    }
                    if (distance < pathLastDist - 0.15) {
                        pathStaleTicks = 0;
                    } else {
                        pathStaleTicks++;
                    }
                    pathLastDist = distance;
                    pathTicks++;
                    if (pathStaleTicks > 60 || (pathTicks > 30 && !path.pathing && !path.active && !path.hasPath)) {
                        BaritoneControl.cancel();
                        CombatUtil.stopMove();
                        attachTerrain(job);
                        job.fail(Errors.NO_PATH, "collect_item found no safe route to " + nearest.blockPosition().toShortString()
                                + " (path blocked after " + pathTicks + " ticks)");
                        return;
                    }
                    job.progress(Math.min(80, 5 + pathTicks / 20));
                    return;
                }
            }

            // Final approach: safe to move directly within pickup range.
            MovementSafety.Risk finalRisk = MovementSafety.checkAhead(player,
                    nearest.getX() - player.getX(), nearest.getZ() - player.getZ(), false);
            if (finalRisk != null) {
                CombatUtil.stopMove();
                job.fail(finalRisk.code, finalRisk.message);
                return;
            }
            if (distance < lastDist - 0.05) {
                stuckTicks = 0;
            } else {
                stuckTicks++;
            }
            lastDist = distance;
            if (stuckTicks > 60) {
                CombatUtil.stopMove();
                attachTerrain(job);
                job.fail(Errors.NO_PROGRESS, "item target did not get closer for 3s; path is blocked");
                return;
            }
            Vec3 delta = nearest.position().subtract(player.position());
            double horizontal = Math.sqrt(delta.x * delta.x + delta.z * delta.z);
            // A drop one block under the feet is inside the floor and cannot be picked up by
            // jumping at the same spot. Step to the neighbouring cell first; pickup range is
            // measured from the player's bounding box, so being beside the hole often suffices.
            if (horizontal < 0.5 && delta.y < -0.5) {
                if (++belowTicks > 40) {
                    CombatUtil.stopMove();
                    attachTerrain(job);
                    job.fail(Errors.NO_PROGRESS, "drop is below pickup reach at "
                            + nearest.blockPosition().toShortString() + " after side-step attempts");
                    return;
                }
                double sx = player.getX() >= nearest.getX() ? 0.26 : -0.26;
                player.setDeltaMovement(sx, player.getDeltaMovement().y, 0.0);
                if (player.onGround() && belowTicks % 10 == 0 && !headBlocked(player, level)) {
                    player.jumpFromGround();
                }
                job.metric("stepAside", MathUtil.round2(sx));
                return;
            }
            belowTicks = 0;
            if (horizontal > 0.05) {
                double speed = 0.22;
                player.setDeltaMovement(delta.x / horizontal * speed, player.getDeltaMovement().y, delta.z / horizontal * speed);
                if (player.horizontalCollision && player.onGround() && stuckTicks % 10 == 0 && !headBlocked(player, level)) {
                    player.jumpFromGround();
                }
            } else if (player.onGround() && Math.abs(delta.y) < 1.6 && stuckTicks % 10 == 0 && !headBlocked(player, level)) {
                player.jumpFromGround();
            }
        }

        private List<ItemEntity> targetItems(ClientLevel level, LocalPlayer player) {
            AABB box = player.getBoundingBox().inflate(Math.max(1.0, radius));
            List<ItemEntity> out = new ArrayList<>();
            for (ItemEntity entity : level.getEntitiesOfClass(ItemEntity.class, box)) {
                if (entity.getItem().is(item)) {
                    out.add(entity);
                }
            }
            out.sort((a, b) -> Double.compare(a.distanceToSqr(player), b.distanceToSqr(player)));
            return out;
        }

        private int countTargets(ClientLevel level, LocalPlayer player) {
            return countItems(targetItems(level, player));
        }

        private int countItems(List<ItemEntity> items) {
            int total = 0;
            for (ItemEntity entity : items) {
                total += entity.getItem().getCount();
            }
            return total;
        }

        private int countInventory(LocalPlayer player) {
            int total = 0;
            for (int i = 0; i < 36; i++) {
                ItemStack stack = player.getInventory().getItem(i);
                if (stack.is(item)) {
                    total += stack.getCount();
                }
            }
            return total;
        }

        private void succeed(Jobs.Job job, String reason, LocalPlayer player, boolean inventoryFull) {
            if (pathing) {
                BaritoneControl.cancel();
                pathing = false;
            }
            collected = Math.max(0, countInventory(player) - startInventory);
            job.metric("collected", collected);
            job.metric("remainingInRange", remaining);
            JsonObject r = new JsonObject();
            r.addProperty("item", itemId);
            r.addProperty("collected", collected);
            r.addProperty("requested", requested);
            r.addProperty("remainingInRange", remaining);
            r.addProperty("inventoryFull", inventoryFull);
            r.addProperty("freeSlotsBefore", freeSlotsBefore);
            r.addProperty("freeSlotsAfter", InventoryService.freeSlots(player));
            r.addProperty("ticks", ticks);
            r.addProperty("reason", reason);
            job.succeed(r);
        }
    }

    private static void attachTerrain(Jobs.Job job) {
        try {
            job.metric("localTerrain", LocalTerrain.snapshot());
        } catch (Throwable ignored) {
            // Never hide the original collect failure behind terrain sampling.
        }
    }
}
