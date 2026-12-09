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
    private static final Map<Integer, Integer> COUNTS = new HashMap<>();
    private static final Map<Integer, String> IDS = new HashMap<>();
    private static final Map<Integer, Integer> SNAP_COUNTS = new HashMap<>();
    private static final Map<Integer, String> SNAP_IDS = new HashMap<>();
    private static boolean countsReady;
    private static boolean snapshotReady;
    private static final JsonArray NOTICES = new JsonArray();
    private static final int MAX = 20;

    private static void addNotice(String line) {
        for (int i = 0; i < NOTICES.size(); i++) {
            if (line.equals(NOTICES.get(i).getAsString())) {
                return;
            }
        }
        NOTICES.add(line);
        while (NOTICES.size() > MAX) {
            NOTICES.remove(0);
        }
    }

    public static void tick(LocalPlayer player) {
        if (player == null || !(player.level() instanceof ClientLevel level)) {
            PREVIOUS.clear();
            COUNTS.clear();
            countsReady = false;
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
                addNotice(slot + " " + id + " " + stack.getCount());
            }
        }
        // Fallback for pickups that are collected in the same tick the entity appears:
        // compare slot counts. This also fires for craft gains; the live test for a
        // picked-up thrown stack is the authoritative case.
        Map<Integer, Integer> currentCounts = new HashMap<>();
        Map<Integer, String> currentIds = new HashMap<>();
        for (int i = 0; i < 36; i++) {
            ItemStack stack = player.getInventory().getItem(i);
            if (stack.isEmpty()) {
                continue;
            }
            String id = net.minecraft.core.registries.BuiltInRegistries.ITEM
                    .getKey(stack.getItem()).toString();
            currentCounts.put(i, stack.getCount());
            currentIds.put(i, id);
            if (countsReady) {
                int before = COUNTS.getOrDefault(i, 0);
                String beforeId = IDS.get(i);
                int delta = stack.getCount() - before;
                if (delta > 0 || (beforeId != null && !beforeId.equals(id))) {
                    addNotice(i + " " + id + " " + Math.max(1, delta));
                }
            }
        }
        COUNTS.clear();
        COUNTS.putAll(currentCounts);
        IDS.clear();
        IDS.putAll(currentIds);
        countsReady = true;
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

    /** Compare inventory at get_state time, independent of item-entity visibility. */
    public static synchronized void snapshot(LocalPlayer player) {
        if (player == null) {
            SNAP_COUNTS.clear();
            SNAP_IDS.clear();
            snapshotReady = false;
            return;
        }
        Map<Integer, Integer> currentCounts = new HashMap<>();
        Map<Integer, String> currentIds = new HashMap<>();
        for (int i = 0; i < 36; i++) {
            ItemStack stack = player.getInventory().getItem(i);
            if (stack.isEmpty()) {
                continue;
            }
            String id = net.minecraft.core.registries.BuiltInRegistries.ITEM
                    .getKey(stack.getItem()).toString();
            currentCounts.put(i, stack.getCount());
            currentIds.put(i, id);
            if (!snapshotReady) {
                continue;
            }
            int before = SNAP_COUNTS.getOrDefault(i, 0);
            String beforeId = SNAP_IDS.get(i);
            int delta = stack.getCount() - before;
            if (delta > 0 || (beforeId != null && !beforeId.equals(id))) {
                addNotice(i + " " + id + " " + Math.max(1, delta));
            }
        }
        SNAP_COUNTS.clear();
        SNAP_COUNTS.putAll(currentCounts);
        SNAP_IDS.clear();
        SNAP_IDS.putAll(currentIds);
        snapshotReady = true;
    }

    public static synchronized JsonArray drain() {
        JsonArray out = NOTICES.deepCopy();
        while (NOTICES.size() > 0) {
            NOTICES.remove(0);
        }
        return out;
    }
}
