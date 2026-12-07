package dev.mcp.bridge;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.network.protocol.game.ServerboundPlayerActionPacket;
import net.minecraft.network.protocol.game.ServerboundUseItemPacket;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.entity.monster.Enemy;
import net.minecraft.world.inventory.ClickType;
import net.minecraft.world.item.BowItem;
import net.minecraft.world.item.CrossbowItem;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.ShieldItem;
import net.minecraft.world.item.SwordItem;
import net.minecraft.world.item.AxeItem;
import net.minecraft.world.item.TridentItem;

import java.util.List;

/** Shared helpers for the Ph8 close/far/escape combat jobs. */
public final class CombatUtil {
    private CombatUtil() {
    }

    public static Entity nearestEnemy(LocalPlayer player, double radius) {
        return nearestEnemy(player, radius, 8.0);
    }

    /** Vertical-aware melee target selection: a surface mob is not a target from a deep cave. */
    public static Entity nearestEnemy(LocalPlayer player, double radius, double maxVertical) {
        List<Entity> list = player.level().getEntities(player, player.getBoundingBox().inflate(radius),
                e -> e instanceof Enemy && e.isAlive() && e != player);
        Entity best = null;
        double bestD = Double.MAX_VALUE;
        for (Entity e : list) {
            double dy = Math.abs(e.getY() - player.getY());
            // Large bosses such as Twilight Forest's Naga can have a hitbox/path that the small
            // local walkability search rejects even on an open arena. Accept a visible high-health
            // Enemy at close range, but never a wall-blocked one.
            boolean bossLike = e instanceof Enemy
                    && e instanceof net.minecraft.world.entity.LivingEntity le
                    && le.getMaxHealth() >= 100.0f
                    && player.distanceTo(e) <= 16.0
                    && player.hasLineOfSight(e);
            if (dy > maxVertical && !bossLike) continue;
            boolean walkable = PathReachability.reachable(player, e, 15);
            // Flying blazes/dragons may hover above the platform with no ground path; accept a
            // visible flying target, but never a wall-blocked one.
            boolean flying = e instanceof net.minecraft.world.entity.monster.Blaze
                    || e instanceof net.minecraft.world.entity.boss.enderdragon.EnderDragon;
            boolean visibleFlying = flying
                    && player.distanceTo(e) < (e instanceof net.minecraft.world.entity.boss.enderdragon.EnderDragon ? 64 : 16)
                    && player.hasLineOfSight(e);
            if (!walkable && !visibleFlying && !bossLike) continue;
            double d = player.distanceToSqr(e);
            if (d < bestD) {
                bestD = d;
                best = e;
            }
        }
        return best;
    }

    /**
     * Ranged fallback target: may be unreachable on foot, but must be in range and have a clear
     * projectile line of sight. Vertical separation is deliberately bounded too.
     */
    public static Entity nearestRangedEnemy(LocalPlayer player, double radius, double maxVertical) {
        List<Entity> list = player.level().getEntities(player, player.getBoundingBox().inflate(radius),
                e -> e instanceof Enemy && e.isAlive() && e != player);
        Entity best = null;
        double bestD = Double.MAX_VALUE;
        for (Entity e : list) {
            if (Math.abs(e.getY() - player.getY()) > maxVertical) continue;
            if (!player.hasLineOfSight(e)) continue;
            double d = player.distanceToSqr(e);
            if (d < bestD) {
                bestD = d;
                best = e;
            }
        }
        return best;
    }

    public static int countEnemies(LocalPlayer player, double radius) {
        return player.level().getEntities(player, player.getBoundingBox().inflate(radius),
                e -> e instanceof Enemy && e.isAlive()).size();
    }

    public static Entity findEntityById(LocalPlayer player, int id, double radius) {
        for (Entity e : player.level().getEntities(player, player.getBoundingBox().inflate(radius))) {
            if (e.getId() == id && e.isAlive()) return e;
        }
        return null;
    }

    public static int findItem(LocalPlayer player, String itemId, Class<?> type) {
        for (int i = 0; i < 36; i++) {
            ItemStack s = player.getInventory().getItem(i);
            if (s.isEmpty()) continue;
            if (itemId != null && !itemId.isEmpty()) {
                String id = BuiltInRegistries.ITEM.getKey(s.getItem()).toString();
                if (!id.equals(itemId)) continue;
            }
            if (type != null && !type.isInstance(s.getItem())) continue;
            return i;
        }
        return -1;
    }

    public static int findMelee(LocalPlayer player, String requested) {
        int requestedSlot = requested == null || requested.isEmpty() ? -1 : findItem(player, requested, null);
        if (requestedSlot >= 0) return requestedSlot;
        for (int i = 0; i < 36; i++) {
            ItemStack s = player.getInventory().getItem(i);
            if (!s.isEmpty() && (s.getItem() instanceof SwordItem || s.getItem() instanceof AxeItem)) return i;
        }
        return -1;
    }

    public static int findRanged(LocalPlayer player, String requested) {
        int requestedSlot = requested == null || requested.isEmpty() ? -1 : findItem(player, requested, null);
        if (requestedSlot >= 0) return requestedSlot;
        for (int i = 0; i < 36; i++) {
            ItemStack s = player.getInventory().getItem(i);
            if (!s.isEmpty() && (s.getItem() instanceof BowItem || s.getItem() instanceof CrossbowItem
                    || s.getItem() instanceof TridentItem)) return i;
        }
        return -1;
    }

    public static int arrows(LocalPlayer player) {
        return arrows((Player) player);
    }

    public static int arrows(Player player) {
        int n = 0;
        for (int i = 0; i < 36; i++) {
            ItemStack s = player.getInventory().getItem(i);
            if (!s.isEmpty() && BuiltInRegistries.ITEM.getKey(s.getItem()).getPath().equals("arrow")) n += s.getCount();
        }
        return n;
    }

    public static boolean hasShield(LocalPlayer player) {
        return player.getOffhandItem().getItem() instanceof ShieldItem;
    }

    /** Number of other living hostiles within radius, excluding the current target. */
    public static int countOtherEnemies(LocalPlayer player, double radius, Entity exclude) {
        return player.level().getEntities(player, player.getBoundingBox().inflate(radius),
                e -> e instanceof Enemy && e.isAlive() && e != player && e != exclude).size();
    }

    /** True when a living target is in its melee attack animation/wind-up. */
    public static boolean targetAttacking(Entity target) {
        if (!(target instanceof net.minecraft.world.entity.LivingEntity le)) return false;
        return le.swinging || le.getAttackAnim(0.5f) > 0.1f;
    }

    /** True after receiving/blocking a hit (hurtTime) or actually losing health. */
    public static boolean tookHit(LocalPlayer player, float healthBefore) {
        return player.hurtTime > 0 || player.getHealth() < healthBefore - 0.01f;
    }

    public static boolean isRangedWeapon(ItemStack stack) {
        return stack != null && !stack.isEmpty()
                && (stack.getItem() instanceof BowItem || stack.getItem() instanceof CrossbowItem
                || stack.getItem() instanceof TridentItem);
    }

    /**
     * Move a shield from the hotbar into the offhand using the real swap packet. The server is the
     * authority; callers should treat a shield as usable only after hasShield() becomes true.
     */
    public static boolean equipShield(LocalPlayer player) {
        if (player == null || hasShield(player)) return true;
        int slot = -1;
        for (int i = 0; i < 9; i++) {
            if (player.getInventory().getItem(i).getItem() instanceof ShieldItem) {
                slot = i;
                break;
            }
        }
        if (slot < 0 || player.connection == null || Minecraft.getInstance().gameMode == null) return false;
        // Swap the hotbar shield into the offhand through the normal inventory click path. This
        // updates the client menu and sends the authoritative click packet in one step.
        Minecraft.getInstance().gameMode.handleInventoryMouseClick(
                player.inventoryMenu.containerId, 36 + slot, 40, ClickType.SWAP, player);
        return true;
    }

    /** Whether a ranged weapon can currently see and hit the target. */
    public static boolean canShoot(LocalPlayer player, Entity target) {
        return player != null && target != null && target.isAlive()
                && player.distanceTo(target) <= 64.0
                && player.hasLineOfSight(target);
    }

    public static int remaining(ItemStack stack) {
        if (stack == null || stack.isEmpty()) return -1;
        int max = stack.getMaxDamage();
        return max <= 0 ? Integer.MAX_VALUE : max - stack.getDamageValue();
    }

    public static boolean usableWeapon(ItemStack stack) {
        return stack != null && !stack.isEmpty() && remaining(stack) > 0;
    }

    public static void face(LocalPlayer player, Entity target) {        double dx = target.getX() - player.getX();
        double dz = target.getZ() - player.getZ();
        double dy = (target.getY() + target.getBbHeight() * 0.5) - player.getEyeY();
        double horizontal = Math.sqrt(dx * dx + dz * dz);
        float yaw = (float) Math.toDegrees(Math.atan2(-dx, dz));
        float pitch = (float) (-Math.toDegrees(Math.atan2(dy, horizontal)));
        player.setYRot(yaw);
        player.setXRot(pitch);
        player.setYHeadRot(yaw);
        player.setYBodyRot(yaw);
        // Server-side shield facing uses the server player's rotation, not the client-only setters.
        if (player.connection != null) {
            player.connection.send(new net.minecraft.network.protocol.game.ServerboundMovePlayerPacket.Rot(
                    yaw, pitch, player.onGround()));
        }
    }

    /** Push the current look rotation to the integrated server before a look-dependent action. */
    public static void syncRotation(LocalPlayer player) {
        if (player == null || player.connection == null) return;
        player.connection.send(new net.minecraft.network.protocol.game.ServerboundMovePlayerPacket.Rot(
                player.getYRot(), player.getXRot(), player.onGround()));
    }

    /**
     * Client-only pearl parry: rotate the local player, then use the vanilla attack packet path.
     * No integrated-server shortcut is allowed here; a dedicated server must see exactly
     * the same ServerboundInteractPacket a real client would send.
     */
    public static void deflectProjectile(LocalPlayer player, Entity pearl) {
        if (player == null || pearl == null) return;
        syncRotation(player);
        Minecraft mc = Minecraft.getInstance();
        if (mc.gameMode != null) {
            mc.gameMode.attack(player, pearl);
        } else {
            player.attack(pearl);
        }
        player.swing(net.minecraft.world.InteractionHand.MAIN_HAND);
    }

    /** Shared projectile aim: lead the target, then solve the bow/crossbow pitch numerically. */
    public static void aimRanged(LocalPlayer p, Entity target, double aimOffset) {
        if (p == null || target == null) return;
        ItemStack held = p.getMainHandItem();
        double speed = held.getItem() instanceof CrossbowItem ? 3.15
                : held.getItem() instanceof TridentItem ? 2.5 : 3.0;
        double dx = target.getX() - p.getX();
        double dz = target.getZ() - p.getZ();
        double dy = (target.getY() + target.getBbHeight() * 0.5 + aimOffset) - p.getEyeY();
        double horizontal = Math.sqrt(dx * dx + dz * dz);
        double t = horizontal / Math.max(0.1, speed);
        dx += target.getDeltaMovement().x * t;
        dz += target.getDeltaMovement().z * t;
        dy += target.getDeltaMovement().y * t;
        horizontal = Math.sqrt(dx * dx + dz * dz);
        float yaw = (float) Math.toDegrees(Math.atan2(-dx, dz));
        double bestPitch = 0;
        double bestErr = Double.MAX_VALUE;
        for (double upDeg = -75; upDeg <= 80; upDeg += 0.25) {
            double rad = Math.toRadians(upDeg);
            double vx = speed * Math.cos(rad);
            double vy = speed * Math.sin(rad);
            double x = 0;
            double y = 0;
            for (int i = 0; i < 260; i++) {
                x += vx;
                y += vy;
                vx *= 0.99;
                vy = vy * 0.99 - 0.05;
                if (x >= horizontal) break;
            }
            double err = Math.abs(y - dy);
            if (err < bestErr) {
                bestErr = err;
                bestPitch = upDeg;
            }
        }
        p.setYRot(yaw);
        p.setXRot((float) -bestPitch);
        p.setYHeadRot(yaw);
        p.setYBodyRot(yaw);
        // The integrated server uses its own rotation state; without this packet, a perfectly
        // aimed client still fires along the old yaw/pitch.
        if (p.connection != null) {
            p.connection.send(new net.minecraft.network.protocol.game.ServerboundMovePlayerPacket.Rot(
                    p.getYRot(), p.getXRot(), p.onGround()));
        }
    }

    public static void moveToward(LocalPlayer player, Entity target, boolean sprint) {        face(player, target);
        Minecraft mc = Minecraft.getInstance();
        mc.options.keyUp.setDown(true);
        mc.options.keySprint.setDown(sprint);
        // Jump both for a collision/step and for a target that is one or more blocks above.
        boolean needUp = target.getY() > player.getY() + 0.55;
        mc.options.keyJump.setDown(player.onGround() && (player.horizontalCollision || needUp));
    }

    /** Run directly away from a target while keeping the camera on it. */
    public static void moveAway(LocalPlayer player, Entity target) {
        face(player, target);
        player.setYRot(player.getYRot() + 180.0f);
        player.setXRot(0.0f);
        Minecraft mc = Minecraft.getInstance();
        mc.options.keyUp.setDown(true);
        mc.options.keySprint.setDown(true);
        mc.options.keyJump.setDown(player.onGround() && player.horizontalCollision);
    }

    /**
     * Movement/aim actions must run on the world screen. If a container/inventory screen is
     * open, vanilla does not tick movement keys, so walk/path jobs look like no_progress.
     */
    public static void closeGui() {
        Minecraft mc = Minecraft.getInstance();
        if (mc.player != null && mc.player.containerMenu != null
                && mc.player.containerMenu != mc.player.inventoryMenu) {
            try { mc.player.closeContainer(); } catch (Throwable ignored) { }
        }
        if (mc.screen != null) {
            try { mc.setScreen(null); } catch (Throwable ignored) { }
        }
    }

    public static void stopMove() {
        Minecraft mc = Minecraft.getInstance();
        mc.options.keyUp.setDown(false);
        mc.options.keySprint.setDown(false);
        mc.options.keyJump.setDown(false);
    }

    /** Replay the vanilla right-click start path (Minecraft.startUseItem). */
    public static boolean playerUse() {
        try {
            Minecraft mc = Minecraft.getInstance();
            if (mc.screen != null) mc.setScreen(null);
            java.lang.reflect.Method m = Minecraft.class.getDeclaredMethod("startUseItem");
            m.setAccessible(true);
            m.invoke(mc);
            return mc.player != null && mc.player.isUsingItem();
        } catch (Throwable t) {
            EventPush.pushCombat("playerUse failed: " + t);
            return false;
        }
    }

    /** Send the packet a real client sends when the player presses use. */
    public static void sendUsePacket(LocalPlayer p) {
        sendUsePacket(p, net.minecraft.world.InteractionHand.MAIN_HAND);
    }

    public static void sendUsePacket(LocalPlayer p, net.minecraft.world.InteractionHand hand) {
        if (p == null || p.connection == null) return;
        p.connection.send(new ServerboundUseItemPacket(hand, 0, p.getYRot(), p.getXRot()));
    }

    /** Send the packet a real client sends when the player releases use. */
    public static void sendReleasePacket(LocalPlayer p) {
        if (p == null || p.connection == null) return;
        p.connection.send(new ServerboundPlayerActionPacket(
                ServerboundPlayerActionPacket.Action.RELEASE_USE_ITEM,
                BlockPos.ZERO, Direction.DOWN));
    }

    /** Drive a real right-button press/release through MouseHandler.onPress, like a player. */
    public static void mouseRightClick(boolean pressed) {
        try {
            Minecraft mc = Minecraft.getInstance();
            if (mc.screen != null) mc.setScreen(null);
            long window = mc.getWindow() == null ? 0L : mc.getWindow().getWindow();
            java.lang.reflect.Method m = net.minecraft.client.MouseHandler.class
                    .getDeclaredMethod("onPress", long.class, int.class, int.class, int.class);
            m.setAccessible(true);
            m.invoke(mc.mouseHandler, window, 1, pressed ? 1 : 0, 0);
        } catch (Throwable t) {
            EventPush.pushCombat("mouseRightClick failed: " + t);
        }
    }

    /** Drive the real right mouse button through the vanilla MouseHandler. */
    public static void mouseRight(boolean pressed) {
        try {
            Minecraft mc = Minecraft.getInstance();
            java.lang.reflect.Field f = net.minecraft.client.MouseHandler.class
                    .getDeclaredField("isRightPressed");
            f.setAccessible(true);
            f.setBoolean(mc.mouseHandler, pressed);
        } catch (Throwable t) {
            EventPush.pushCombat("mouseRight failed: " + t);
        }
    }

    /** Fully cancel any item use, including the server release packet and injected mouse state. */
    public static void releaseUse(LocalPlayer p) {
        if (p == null) return;
        Minecraft mc = Minecraft.getInstance();
        mouseRightClick(false);
        mc.options.keyUse.setDown(false);
        if (mc.gameMode != null) mc.gameMode.releaseUsingItem(p);
        p.stopUsingItem();
    }

    public static void attack(LocalPlayer player, Entity target) {
        Minecraft mc = Minecraft.getInstance();
        mc.gameMode.releaseUsingItem(player);
        player.stopUsingItem();
        mc.gameMode.attack(player, target);
        player.swing(net.minecraft.world.InteractionHand.MAIN_HAND);
    }

    public static void shieldUp(LocalPlayer player) {
        if (!hasShield(player)) return;
        if (player.isUsingItem()) return;
        // Start the shield in the offhand through the same packet path as a real right-click.
        // Merely setting isRightPressed leaves the server-side player not blocking.
        player.startUsingItem(net.minecraft.world.InteractionHand.OFF_HAND);
        sendUsePacket(player, net.minecraft.world.InteractionHand.OFF_HAND);
        Minecraft.getInstance().options.keyUse.setDown(true);
    }

    public static JsonObject armor(LocalPlayer player) {
        JsonArray a = new JsonArray();
        for (int i = 36; i <= 39; i++) {
            ItemStack s = player.getInventory().getItem(i);
            if (s.isEmpty()) continue;
            JsonObject o = new JsonObject();
            o.addProperty("slot", i);
            o.addProperty("item", BuiltInRegistries.ITEM.getKey(s.getItem()).toString());
            o.addProperty("damage", s.getDamageValue());
            o.addProperty("maxDamage", s.getMaxDamage());
            o.addProperty("remaining", remaining(s));
            a.add(o);
        }
        JsonObject o = new JsonObject();
        o.add("armor", a);
        return o;
    }

    public static JsonObject baseResult(String outcome, LocalPlayer player) {
        JsonObject o = new JsonObject();
        o.addProperty("outcome", outcome);
        o.addProperty("health", player == null ? -1 : MathUtil.round2(player.getHealth()));
        if (player != null) o.add("armor", armor(player).get("armor"));
        return o;
    }

    public static JsonObject bowProbe(LocalPlayer p) {
        JsonObject o = new JsonObject();
        if (p == null) return o;
        ItemStack main = p.getMainHandItem();
        ItemStack off = p.getOffhandItem();
        o.addProperty("main", main.isEmpty() ? "air" : BuiltInRegistries.ITEM.getKey(main.getItem()).toString());
        o.addProperty("off", off.isEmpty() ? "air" : BuiltInRegistries.ITEM.getKey(off.getItem()).toString());
        o.addProperty("arrows", arrows(p));
        o.addProperty("using", p.isUsingItem());
        o.addProperty("blocking", p.isBlocking());
        o.addProperty("useRemaining", p.getUseItemRemainingTicks());
        o.addProperty("useItem", p.getUseItem().isEmpty() ? "air" : BuiltInRegistries.ITEM.getKey(p.getUseItem().getItem()).toString());
        o.addProperty("selected", p.getInventory().selected);
        o.addProperty("keyUse", Minecraft.getInstance().options.keyUse.isDown());
        o.addProperty("gameMode", Minecraft.getInstance().gameMode == null ? "null" : Minecraft.getInstance().gameMode.getClass().getSimpleName());
        o.addProperty("demo", Minecraft.getInstance().isDemo());
        try {
            ItemStack projectile = p.getProjectile(main);
            o.addProperty("projectile", projectile.isEmpty() ? "air" : BuiltInRegistries.ITEM.getKey(projectile.getItem()).toString());
            o.addProperty("projectileCount", projectile.getCount());
        } catch (Throwable t) {
            o.addProperty("projectileError", String.valueOf(t.getMessage()));
        }
        o.addProperty("mode", "client_only");
        return o;
    }
}
