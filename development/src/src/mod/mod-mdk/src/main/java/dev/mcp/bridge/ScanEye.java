package dev.mcp.bridge;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.Vec3;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Ph11 scan_eye: look at a target, cast an 8x8 lattice of rays and return an ASCII map of
 * the first block seen by each ray with its distance.
 */
public final class ScanEye {
    private ScanEye() {
    }

    private static final double[] OFFSETS = {
            -3.5, -2.5, -1.5, -0.5, 0.5, 1.5, 2.5, 3.5,
    };
    private static final double MAX_DISTANCE = 30.0;
    private static final double STEP = 0.25;
    private static final double ANGULAR_STEP = 0.07;

    public static JsonObject scan(JsonObject args) {
        Minecraft mc = Minecraft.getInstance();
        LocalPlayer player = mc.player;
        ClientLevel level = mc.level;
        if (player == null || level == null) {
            throw Errors.notLoaded("the player is not in a world");
        }
        double x = Json.d(args, "x", Double.NaN);
        double y = Json.d(args, "y", Double.NaN);
        double z = Json.d(args, "z", Double.NaN);
        if (Double.isNaN(x) || Double.isNaN(y) || Double.isNaN(z)) {
            throw new Errors.BridgeException(Errors.INTERNAL, "x, y and z are required");
        }

        Actions.facePoint(player, x, y, z);
        Vec3 eye = player.getEyePosition();
        Vec3 forward = new Vec3(x - eye.x, y - eye.y, z - eye.z);
        if (forward.lengthSqr() < 1.0e-6) {
            forward = player.getLookAngle();
        }
        forward = forward.normalize();
        Vec3 right = forward.cross(new Vec3(0, 1, 0));
        if (right.lengthSqr() < 1.0e-6) {
            right = new Vec3(1, 0, 0);
        }
        right = right.normalize();
        Vec3 up = right.cross(forward).normalize();

        Map<String, String> symbolById = new LinkedHashMap<>();
        Map<String, String> idBySymbol = new HashMap<>();
        StringBuilder legend = new StringBuilder(".=air");
        JsonArray map = new JsonArray();
        for (double v : OFFSETS) {
            StringBuilder row = new StringBuilder();
            for (double u : OFFSETS) {
                Vec3 dir = forward
                        .add(right.scale(u * ANGULAR_STEP))
                        .add(up.scale(v * ANGULAR_STEP))
                        .normalize();
                Hit hit = first(level, eye, dir);
                if (hit == null) {
                    row.append('.');
                    continue;
                }
                String symbol = symbol(hit.id, symbolById, idBySymbol, legend);
                row.append(symbol).append('[').append((int) Math.round(hit.distance)).append(']');
            }
            map.add(row.toString());
        }

        JsonObject o = Json.ok();
        o.addProperty("y", MathUtil.round2(y));
        o.add("origin", Json.doubleArray(Math.floor(x), Math.floor(z)));
        o.addProperty("legend", legend.toString());
        o.add("map", map);
        return o;
    }

    private static String symbol(String id, Map<String, String> symbolById,
                                 Map<String, String> idBySymbol, StringBuilder legend) {
        if (symbolById.containsKey(id)) {
            return symbolById.get(id);
        }
        String path = id.contains(":") ? id.substring(id.indexOf(':') + 1) : id;
        String base = path.isEmpty() ? "X" : path.substring(0, 1).toUpperCase();
        String symbol = base;
        int n = 2;
        while (idBySymbol.containsKey(symbol) && !id.equals(idBySymbol.get(symbol))) {
            symbol = base + n++;
        }
        symbolById.put(id, symbol);
        idBySymbol.put(symbol, id);
        legend.append(' ').append(symbol).append('=').append(path);
        return symbol;
    }

    private static Hit first(ClientLevel level, Vec3 eye, Vec3 dir) {
        BlockPos previous = null;
        for (double t = STEP; t <= MAX_DISTANCE; t += STEP) {
            BlockPos pos = BlockPos.containing(eye.add(dir.scale(t)));
            if (pos.equals(previous)) {
                continue;
            }
            previous = pos;
            BlockState state = level.getBlockState(pos);
            if (state.isAir()) {
                continue;
            }
            String id = BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString();
            return new Hit(id, t);
        }
        return null;
    }

    private record Hit(String id, double distance) {
    }
}
