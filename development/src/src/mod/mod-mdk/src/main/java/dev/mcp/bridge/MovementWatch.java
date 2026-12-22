package dev.mcp.bridge;

import com.google.gson.JsonObject;
import net.minecraft.client.player.LocalPlayer;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Central movement watchdog. Every movement job may stay still for at most 3 seconds; a blocked
 * path / collision then becomes an immediate {@code no_progress} result instead of the client
 * pushing forever into the obstacle. The check is in Bridge (not only in a prompt) so it applies
 * to collect_item, collect_drops, path tools, walk/tower and boat movement alike.
 */
public final class MovementWatch {
    private static final long MAX_STILL_MS = 3_000L;
    private static final double MIN_DISPLACEMENT = 0.35;
    private static final Set<String> MOVEMENT_TOOLS = Set.of(
            // path_* has its own 120-tick ProgressWatch; collect/tower have per-job watchdogs.
            // Keeping them here let the global 3 s watchdog fail all movement jobs during path
            // planning or a legitimate mining pause.
            "walk", "walk_to", "walk_dir",
            "boat_sail", "mlg_water"
    );

    private static long stillSince;
    private static double lastX;
    private static double lastY;
    private static double lastZ;
    private static String lastReport;
    private static boolean paused;

    private MovementWatch() {
    }

    /** Temporarily suspend the 3s movement watchdog while a job deliberately mines an obstacle. */
    public static synchronized void pause() {
        paused = true;
        reset();
    }

    public static synchronized void resume() {
        paused = false;
        reset();
    }

    public static String lastReport() {
        return lastReport;
    }

    /** Called once per client tick, on the client thread. */
    public static void tick(LocalPlayer player) {
        if (player == null) {
            reset();
            return;
        }
        Jobs manager = BridgeRuntime.jobs;
        if (manager == null) {
            reset();
            return;
        }
        Set<String> activeMovementTools = new LinkedHashSet<>();
        for (Jobs.Job job : manager.active()) {
            if (!MOVEMENT_TOOLS.contains(job.tool)) continue;
            if (job.state() == Jobs.State.QUEUED || job.state() == Jobs.State.RUNNING) {
                activeMovementTools.add(job.tool);
            }
        }
        if (activeMovementTools.isEmpty()) {
            paused = false;
            reset();
            return;
        }
        if (paused) {
            reset();
            return;
        }
        long now = System.currentTimeMillis();
        double x = player.getX();
        double y = player.getY();
        double z = player.getZ();
        double moved = Math.hypot(Math.hypot(x - lastX, y - lastY), z - lastZ);
        if (stillSince == 0L || moved >= MIN_DISPLACEMENT) {
            stillSince = now;
            lastX = x;
            lastY = y;
            lastZ = z;
            return;
        }
        if (now - stillSince < MAX_STILL_MS) return;

        String tools = String.join(",", activeMovementTools);
        String message = "movement_stuck: " + tools + " moved < " + MIN_DISPLACEMENT
                + " blocks for >3s at " + player.blockPosition().toShortString()
                + " (blocked/collision or path never started); stop and reprobe before retrying";
        lastReport = message;
        for (String tool : activeMovementTools) {
            manager.failTool(tool, Errors.NO_PROGRESS, message);
        }
        JsonObject event = new JsonObject();
        event.addProperty("tools", tools);
        event.addProperty("reason", "no_progress");
        event.addProperty("message", message);
        event.addProperty("x", MathUtil.round2(x));
        event.addProperty("y", MathUtil.round2(y));
        event.addProperty("z", MathUtil.round2(z));
        EventJournal.push("movement_stuck", event);
        EventPush.pushCombat("self-protect/movement: " + message);
        // Start a fresh window for any job another actor starts immediately after this failure.
        reset();
    }

    private static void reset() {
        stillSince = 0L;
        lastX = 0.0;
        lastY = 0.0;
        lastZ = 0.0;
    }
}
