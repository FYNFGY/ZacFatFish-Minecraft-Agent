package dev.mcp.bridge;

import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.material.FluidState;
import net.minecraft.tags.FluidTags;

/**
 * Pre-move safety guard: stop movement that would put the AI player into lava or a deep pit.
 *
 * <p>This is intentionally a *client-side* fast guard, not a replacement for the server's
 * collision checks. It is applied at job start (destination) and while walking/pathing
 * (next step / nearby column). The only escape hatch is {@code force:true} / {@code --force},
 * which is explicit in the tool call and echoed in the result so accidents are visible.</p>
 */
public final class MovementSafety {
    /** Fall distance that counts as a deep pit (blocks below feet). */
    public static final int MAX_FALL_BLOCKS = 4;

    private MovementSafety() {
    }

    public static final class Risk {
        public final String code;
        public final String message;
        public final BlockPos pos;

        Risk(String code, String message, BlockPos pos) {
            this.code = code;
            this.message = message;
            this.pos = pos;
        }
    }

    /** Check the job's destination (feet position) and its immediate neighbors. */
    public static Risk checkDestination(LocalPlayer player, double x, double y, double z, boolean force) {
        if (force || player == null || player.clientLevel == null) {
            return null;
        }
        BlockPos base = BlockPos.containing(x, y, z);
        Risk risk = checkColumn(player.clientLevel, base);
        if (risk != null) {
            return risk;
        }
        // A destination on the rim of a lava lake / ravine is just as dangerous as the center:
        // sample the four direct neighbors, but not diagonals (too many false positives on bridges).
        for (int[] d : new int[][]{{1, 0}, {-1, 0}, {0, 1}, {0, -1}}) {
            risk = checkColumn(player.clientLevel, base.offset(d[0], 0, d[1]));
            if (risk != null) {
                return risk;
            }
        }
        return null;
    }

    /** Check the immediate next step in a walk direction. */
    public static Risk checkAhead(LocalPlayer player, double dx, double dz, boolean force) {
        if (force || player == null || player.clientLevel == null) {
            return null;
        }
        ClientLevel level = player.clientLevel;
        BlockPos feet = player.blockPosition();
        int sx = (int) Math.signum(Math.round(dx * 100) / 100.0);
        int sz = (int) Math.signum(Math.round(dz * 100) / 100.0);
        Risk risk = checkColumn(level, feet.offset(sx, 0, sz));
        if (risk != null) {
            return risk;
        }
        // Check the cell the player's body occupies if it is already at a ledge.
        return checkColumn(level, feet);
    }

    /** Check directly below a target column, treating lava and a long fall as hazards. */
    public static Risk checkColumn(ClientLevel level, BlockPos feet) {
        if (level == null || !level.isLoaded(feet)) {
            return null;
        }
        BlockState at = level.getBlockState(feet);
        BlockState body = level.getBlockState(feet.above());
        if (isLava(at) || isLava(body)) {
            return new Risk(Errors.LAVA_RISK,
                    "lava at " + feet.toShortString() + " lies on the movement path; use force:true (--force) to override", feet);
        }
        int depth = 0;
        BlockPos p = feet.below();
        while (depth <= MAX_FALL_BLOCKS) {
            BlockState s = level.getBlockState(p);
            if (isLava(s)) {
                return new Risk(Errors.LAVA_RISK,
                        "lava below " + feet.toShortString() + " at y=" + p.getY() + "; use force:true (--force) to override", p);
            }
            if (!s.getCollisionShape(level, p).isEmpty()) {
                return null;
            }
            if (isWater(s)) {
                return null; // water breaks the fall / is not a lethal pit
            }
            p = p.below();
            depth++;
        }
        return new Risk(Errors.DEEP_DROP_RISK,
                "deep drop (> " + MAX_FALL_BLOCKS + " blocks) below " + feet.toShortString()
                        + "; use force:true (--force) to override", feet);
    }

    public static boolean isLava(BlockState state) {
        if (state == null) {
            return false;
        }
        FluidState fluid = state.getFluidState();
        return state.is(Blocks.LAVA) || (!fluid.isEmpty() && fluid.is(FluidTags.LAVA));
    }

    private static boolean isWater(BlockState state) {
        FluidState fluid = state.getFluidState();
        return state.is(Blocks.WATER) || (!fluid.isEmpty() && fluid.is(FluidTags.WATER));
    }

    /** Throw a bridge error before a job is created. */
    public static void requireSafe(LocalPlayer player, double x, double y, double z, boolean force) {
        Risk risk = checkDestination(player, x, y, z, force);
        if (risk != null) {
            throw new Errors.BridgeException(risk.code, risk.message);
        }
    }

    public static void requireAhead(LocalPlayer player, double dx, double dz, boolean force) {
        Risk risk = checkAhead(player, dx, dz, force);
        if (risk != null) {
            throw new Errors.BridgeException(risk.code, risk.message);
        }
    }
}
