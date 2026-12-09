package dev.mcp.bridge;

import com.google.gson.JsonArray;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.world.entity.item.ItemEntity;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.phys.AABB;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Ph11 pickup watcher: observes nearby item entities disappearing and records a compact
 * "index id count" line for infoTxt. The line is drained by get_state so it is delivered once.
 */
public final class PickupWatch {
    private PickupWatch() {
    }

    private static final Map<Integer, ItemStack> PREVIOUS = new HashMap<>();
    private static final JsonArray NOTICES = new JsonArray();
    private static final int MAX = 20;

    public static void tick(LocalPlayer player) {
        if (player == null || !(player.level() instanceof ClientLevel level)) {
            PREVIOUS.clear();
            return;
        }
        List<ItemEntity> nearby = level.getEntitiesOfClass(ItemEntity.class,
                new AABB(player.blockPosition()).inflate(3.0),
                e -> e != null && e.isAlive() && !e.getItem().isEmpty());
        Map<Integer, ItemStack> current = new HashMap<>();
        for (ItemEntity e : nearby) {
            current.put(e.getId(), e.getItem().copy());
        }
        if (!PREVIOUS.isEmpty()) {
            for (Map.Entry<Integer, ItemStack> e : PREVIOUS.entrySet()) {
                if (current.containsKey(e.getKey())) {
                    continue;
                }
                ItemStack stack = e.getValue();
                String id = net.minecraft.core.registries.BuiltInRegistries.ITEM
                        .getKey(stack.getItem()).toString();
                int slot = findSlot(player, id);
                if (slot < 0) {
                    continue;
                }
                NOTICES.add(slot + " " + id + " " + stack.getCount());
                while (NOTICES.size() > MAX) {
                    NOTICES.remove(0);
                }
            }
        }
        PREVIOUS.clear();
        PREVIOUS.putAll(current);
    }

    private static int findSlot(LocalPlayer player, String id) {
        for (int i = 0; i < 36; i++) {
            ItemStack stack = player.getInventory().getItem(i);
            if (stack.isEmpty()) {
                continue;
            }
            if (net.minecraft.core.registries.BuiltInRegistries.ITEM
                    .getKey(stack.getItem()).toString().equals(id)) {
                return i;
            }
        }
        return -1;
    }

    public static synchronized JsonArray drain() {
        JsonArray out = NOTICES.deepCopy();
        while (NOTICES.size() > 0) {
            NOTICES.remove(0);
        }
        return out;
    }
}
