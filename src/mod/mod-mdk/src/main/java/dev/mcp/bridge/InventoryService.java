package dev.mcp.bridge;

import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;

/**
 * M1: one place that answers "can this inventory accept N of this item?".
 *
 * <p>The old server only looked at {@code usedSlots == 36}, which is wrong for two reasons:
 * a full bag can still accept an item into an existing partial stack, and 36 used slots does not
 * mean a particular item cannot fit (e.g. a 64-stack of dirt is not a 64-stack of diamonds).</p>
 *
 * <p>Capacity = free space in existing matching stacks + free slots * max stack size. The
 * canonical count is 36 player slots (hotbar 0..8 + main 9..35); the off-hand is intentionally
 * not counted, matching the old inventory definition.</p>
 */
public final class InventoryService {
    private InventoryService() {
    }

    /** Bridge RPC `inventory_capacity { item_id, count }`. */
    public static JsonObject capacity(JsonObject args) {
        LocalPlayer player = Minecraft.getInstance().player;
        if (player == null) {
            throw Errors.notLoaded("the player is not in a world");
        }
        String itemId = Json.str(args, "item_id", Json.str(args, "item", null));
        int count = MathUtil.clamp(Json.i(args, "count", 1), 1, 2304);
        return capacity(player, itemId, count);
    }

    /** Pure capacity calculation for one item id and requested count. */
    public static JsonObject capacity(LocalPlayer player, String itemId, int requested) {
        int count = MathUtil.clamp(requested, 1, 2304);
        String canonical = itemId == null ? "" : itemId.trim();
        Item item = resolveItem(canonical);
        int maxStack = item == null ? 64 : Math.max(1, new ItemStack(item).getMaxStackSize());
        int freeSlots = 0;
        int matching = 0;
        for (int i = 0; i < 36; i++) {
            ItemStack stack = player.getInventory().getItem(i);
            if (stack.isEmpty()) {
                freeSlots++;
                continue;
            }
            if (item != null && stack.is(item)) {
                matching += Math.max(0, stack.getMaxStackSize() - stack.getCount());
            }
        }
        int totalCapacity = matching + freeSlots * maxStack;
        int neededSlots = (int) Math.ceil(Math.max(0, count - matching) / (double) maxStack);
        boolean canAccept = count <= totalCapacity;
        JsonObject o = Json.ok();
        o.addProperty("item", item == null ? canonical : BuiltInRegistries.ITEM.getKey(item).toString());
        o.addProperty("requested", count);
        o.addProperty("maxStackSize", maxStack);
        o.addProperty("usedSlots", 36 - freeSlots);
        o.addProperty("freeSlots", freeSlots);
        o.addProperty("matchingPartialCapacity", matching);
        o.addProperty("stackCapacity", matching);
        o.addProperty("totalCapacity", totalCapacity);
        o.addProperty("canAcceptCount", totalCapacity);
        o.addProperty("neededSlots", neededSlots);
        o.addProperty("canAccept", canAccept);
        o.addProperty("inventoryFull", !canAccept);
        if (item == null) {
            o.addProperty("unknownItem", true);
        }
        return o;
    }

    /** Number of empty player slots (0..35). */
    public static int freeSlots(LocalPlayer player) {
        int free = 0;
        for (int i = 0; i < 36; i++) {
            if (player.getInventory().getItem(i).isEmpty()) {
                free++;
            }
        }
        return free;
    }

    /** True when at least one generic item of the given stack size can enter the inventory. */
    public static boolean canAcceptAny(LocalPlayer player) {
        if (freeSlots(player) > 0) {
            return true;
        }
        // No empty slot: only an existing partially-filled stack can accept another item. The caller
        // does not know which item a chest/fish/trade will produce, so this is deliberately conservative.
        for (int i = 0; i < 36; i++) {
            ItemStack stack = player.getInventory().getItem(i);
            if (!stack.isEmpty() && stack.getCount() < stack.getMaxStackSize()) {
                return true;
            }
        }
        return false;
    }

    private static Item resolveItem(String itemId) {
        if (itemId == null || itemId.isBlank()) {
            return null;
        }
        try {
            ResourceLocation key = ResourceLocation.tryParse(itemId.contains(":") ? itemId : "minecraft:" + itemId);
            if (key == null) {
                return null;
            }
            Item item = BuiltInRegistries.ITEM.get(key);
            return item == null || item == Items.AIR ? null : item;
        } catch (Throwable ignored) {
            return null;
        }
    }
}
