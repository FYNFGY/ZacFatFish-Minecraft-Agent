package dev.mcp.bridge;

import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.core.BlockPos;
import net.minecraft.tags.FluidTags;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.Vec3;

/**
 * Ph11 openness: cast rays from the player's eye toward an 8x8x8 lattice of points
 * in a cube of side 8 centred on the player. A ray is open when it reaches 30 blocks
 * without hitting a block. Water is transparent; lava is blocking.
 */
public final class Openness {
    private Openness() {
    }

    private static final double[] OFFSETS = {
            -3.5, -2.5, -1.5, -0.5, 0.5, 1.5, 2.5, 3.5,
    };
    private static final double MAX_DISTANCE = 30.0;
    private static final double STEP = 0.25;
    private static final long CACHE_MS = 250L;

    private static long cacheAt;
    private static long cachePos = Long.MIN_VALUE;
    private static String cacheDimension;
    private static double cacheX;
    private static double cacheY;
    private static double cacheZ;
    private static double cacheValue;

    public static double compute(LocalPlayer player, ClientLevel level) {
        if (player == null || level == null) {
            return 0.0;
        }
        long now = System.currentTimeMillis();
        BlockPos pos = player.blockPosition();
        String dimension = level.dimension().location().toString();
        double x = player.getX();
        double y = player.getEyeY();
        double z = player.getZ();
        if (cachePos == pos.asLong()
                && dimension.equals(cacheDimension)
                && now - cacheAt <= CACHE_MS
                && Math.abs(x - cacheX) + Math.abs(y - cacheY) + Math.abs(z - cacheZ) < 0.5) {
            return cacheValue;
        }

        Vec3 eye = new Vec3(x, y, z);
        int open = 0;
        int total = 0;
        for (double dx : OFFSETS) {
            for (double dy : OFFSETS) {
                for (double dz : OFFSETS) {
                    Vec3 direction = new Vec3(dx, dy, dz);
                    if (direction.lengthSqr() < 1.0e-9) {
                        continue;
                    }
                    total++;
                    if (!blocked(level, eye, direction.normalize())) {
                        open++;
                    }
                }
            }
        }
        double value = total == 0 ? 0.0 : MathUtil.round2((double) open / total);
        cacheAt = now;
        cachePos = pos.asLong();
        cacheDimension = dimension;
        cacheX = x;
        cacheY = y;
        cacheZ = z;
        cacheValue = value;
        return value;
    }

    private static boolean blocked(ClientLevel level, Vec3 eye, Vec3 direction) {
        BlockPos previous = null;
        for (double t = STEP; t <= MAX_DISTANCE; t += STEP) {
            BlockPos pos = BlockPos.containing(eye.add(direction.scale(t)));
            if (pos.equals(previous)) {
                continue;
            }
            previous = pos;
            BlockState state = level.getBlockState(pos);
            if (state.isAir()) {
                continue;
            }
            // Solid waterlogged blocks still collide; only pure water is transparent.
            if (!state.getCollisionShape(level, pos).isEmpty()) {
                return true;
            }
            if (state.getFluidState().is(FluidTags.LAVA)) {
                return true;
            }
            if (state.getFluidState().is(FluidTags.WATER)) {
                continue;
            }
        }
        return false;
    }
}
