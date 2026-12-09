package dev.mcp.bridge;

import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.world.entity.item.ItemEntity;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.Vec3;

import java.util.List;

/** Ph11 drop_item: drop the selected/specified stack toward a world target and verify the result. */
public final class DropItemJob implements Jobs.TickTask {
    private final double tx;
    private final double ty;
    private final double tz;
    private final int slot;
    private final int waitTicks;
    private int ticks;
    private int wait;
    private String itemId;
    private int count;
    private boolean done;
    private boolean dropped;

    public DropItemJob(double tx, double ty, double tz, int slot, int waitTicks) {
        this.tx = tx;
        this.ty = ty;
        this.tz = tz;
        this.slot = slot;
        this.waitTicks = MathUtil.clamp(waitTicks, 1, 100);
    }

    @Override
    public void start(Jobs.Job job) {
        LocalPlayer player = Minecraft.getInstance().player;
        if (player == null) {
            job.fail(Errors.NOT_LOADED, "the player is not in a world");
            return;
        }
        ItemStack stack = slot >= 0 && slot <= 35
                ? player.getInventory().getItem(slot)
                : player.getInventory().getItem(player.getInventory().selected);
        if (stack == null || stack.isEmpty()) {
            job.fail(Errors.BLOCKED, "no item in the selected drop slot");
            return;
        }
        itemId = net.minecraft.core.registries.BuiltInRegistries.ITEM.getKey(stack.getItem()).toString();
        count = stack.getCount();
        Actions.facePoint(player, tx, ty, tz);
        player.drop(stack.copy(), false);
        dropped = true;
        job.metric("item", itemId);
        job.metric("count", count);
        job.metric("target", Json.doubleArray(tx, ty, tz));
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
        if (!dropped) {
            job.fail(Errors.BLOCKED, "the item was not dropped");
            done = true;
            return;
        }
        if (++wait < waitTicks) {
            return;
        }
        Vec3 target = new Vec3(tx, ty, tz);
        List<ItemEntity> found = level.getEntitiesOfClass(
                ItemEntity.class, new AABB(target, target).inflate(6.0), e -> {
                    ItemStack s = e.getItem();
                    return s != null && !s.isEmpty() && itemId != null
                            && net.minecraft.core.registries.BuiltInRegistries.ITEM
                            .getKey(s.getItem()).toString().equals(itemId);
                });
        JsonObject out = Json.ok();
        out.addProperty("item", itemId == null ? "" : itemId);
        out.addProperty("count", count);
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