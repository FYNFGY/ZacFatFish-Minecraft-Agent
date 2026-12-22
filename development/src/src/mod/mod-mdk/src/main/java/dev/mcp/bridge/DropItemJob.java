package dev.mcp.bridge;

import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.world.entity.item.ItemEntity;
import net.minecraft.world.inventory.ClickType;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.Vec3;

import java.util.List;

/**
 * Ph11 drop_item: drop a stack using the server-synced vanilla DROP_ALL_ITEMS action, then
 * verify the hotbar slot is empty or an item entity exists. Client-side stack edits and
 * {@code player.drop(copy)} were not authoritative in the live test.
 */
public final class DropItemJob implements Jobs.TickTask {
    private final double tx;
    private final double ty;
    private final double tz;
    private final int requestedSlot;
    private final int waitTicks;
    private int ticks;
    private int wait;
    private int sourceSlot = -1;
    private int hotbar = -1;
    private int state; // 0 find, 1 wait swap, 2 dropped/wait verify, 3 done
    private String itemId;
    private int count;
    private boolean done;

    public DropItemJob(double tx, double ty, double tz, int slot, int waitTicks) {
        this.tx = tx;
        this.ty = ty;
        this.tz = tz;
        this.requestedSlot = slot;
        this.waitTicks = MathUtil.clamp(waitTicks, 1, 100);
    }

    private int menuSlot(int invSlot) {
        return invSlot < 9 ? 36 + invSlot : invSlot;
    }

    private static String idOf(ItemStack stack) {
        return stack == null || stack.isEmpty() ? "minecraft:air"
                : net.minecraft.core.registries.BuiltInRegistries.ITEM.getKey(stack.getItem()).toString();
    }

    @Override
    public void start(Jobs.Job job) {
        LocalPlayer player = Minecraft.getInstance().player;
        if (player == null) {
            job.fail(Errors.NOT_LOADED, "the player is not in a world");
            return;
        }
        sourceSlot = requestedSlot >= 0 && requestedSlot <= 35
                ? requestedSlot
                : player.getInventory().selected;
        ItemStack stack = player.getInventory().getItem(sourceSlot);
        if (stack == null || stack.isEmpty()) {
            job.fail(Errors.BLOCKED, "no item in the selected drop slot");
            return;
        }
        itemId = idOf(stack);
        count = stack.getCount();
        Actions.facePoint(player, tx, ty, tz);
        job.metric("item", itemId);
        job.metric("count", count);
        job.metric("target", Json.doubleArray(tx, ty, tz));

        // Prefer an empty hotbar slot, otherwise use slot 8 as the swap target.
        hotbar = 8;
        for (int h = 8; h >= 0; h--) {
            if (player.getInventory().getItem(h).isEmpty()) {
                hotbar = h;
                break;
            }
        }
        if (sourceSlot == hotbar) {
            Actions.selectSlot(player, hotbar);
            player.drop(true);
            state = 2;
            return;
        }
        Minecraft mc = Minecraft.getInstance();
        if (mc.gameMode == null) {
            job.fail(Errors.NOT_LOADED, "the game mode is not ready");
            return;
        }
        mc.gameMode.handleInventoryMouseClick(player.inventoryMenu.containerId,
                menuSlot(sourceSlot), hotbar, ClickType.SWAP, player);
        state = 1;
    }

    @Override
    public void tick(Jobs.Job job) {
        if (done) {
            return;
        }
        LocalPlayer player = Minecraft.getInstance().player;
        ClientLevel level = Minecraft.getInstance().level;
        if (player == null || level == null) {
            job.fail(Errors.NOT_LOADED, "the player is not in a world");
            done = true;
            return;
        }
        if (state == 1) {
            if (++wait < 5) {
                return;
            }
            if (!idOf(player.getInventory().getItem(hotbar)).equals(itemId)) {
                job.fail(Errors.SERVER_REJECTED, "the SWAP click did not move " + itemId
                        + " into hotbar slot " + hotbar);
                done = true;
                return;
            }
            Actions.selectSlot(player, hotbar);
            player.drop(true);
            wait = 0;
            state = 2;
            return;
        }
        if (state == 2) {
            if (++wait < waitTicks) {
                return;
            }
            boolean stillHeld = !player.getInventory().getItem(hotbar).isEmpty();
            if (stillHeld) {
                done = true;
                job.fail(Errors.SERVER_REJECTED, "the item is still in hotbar slot " + hotbar
                        + " after the drop");
                return;
            }
            // Undo the SWAP so the source slot does not inherit the old hotbar item.
            if (sourceSlot != hotbar) {
                Minecraft mc = Minecraft.getInstance();
                if (mc.gameMode == null) {
                    done = true;
                    job.fail(Errors.NOT_LOADED, "the game mode is not ready");
                    return;
                }
                mc.gameMode.handleInventoryMouseClick(player.inventoryMenu.containerId,
                        menuSlot(sourceSlot), hotbar, ClickType.SWAP, player);
                wait = 0;
                state = 3;
                return;
            }
            finish(job, player, level);
        }
        if (state == 3) {
            if (++wait < 5) {
                return;
            }
            if (!player.getInventory().getItem(sourceSlot).isEmpty()) {
                done = true;
                job.fail(Errors.SERVER_REJECTED, "source slot " + sourceSlot + " is not empty after restore");
                return;
            }
            finish(job, player, level);
        }
    }

    private void finish(Jobs.Job job, LocalPlayer player, ClientLevel level) {
        Vec3 target = new Vec3(tx, ty, tz);
        List<ItemEntity> found = level.getEntitiesOfClass(
                ItemEntity.class, new AABB(target, target).inflate(6.0), e -> {
                    ItemStack s = e.getItem();
                    return s != null && !s.isEmpty() && itemId != null && idOf(s).equals(itemId);
                });
        JsonObject out = Json.ok();
        out.addProperty("item", itemId == null ? "" : itemId);
        out.addProperty("count", count);
        out.addProperty("sourceSlot", sourceSlot);
        out.addProperty("hotbarSlot", hotbar);
        if (!found.isEmpty()) {
            ItemEntity e = found.get(0);
            out.addProperty("outcome", "dropped");
            out.add("position", Json.doubleArray(
                    MathUtil.round2(e.getX()), MathUtil.round2(e.getY()), MathUtil.round2(e.getZ())));
        } else {
            out.addProperty("outcome", "cleared");
        }
        done = true;
        job.succeed(out);
    }
}
