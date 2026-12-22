package dev.mcp.bridge;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.material.FluidState;
import net.minecraft.world.phys.Vec3;
import net.minecraft.world.phys.shapes.VoxelShape;

/**
 * Ph11 local_terrain: five 9x9 ASCII layers around the player's feet.
 * Layer order is ~2, ~1, ~0, ~-1, ~-2. The ~0 layer is the player's feet block Y.
 */
public final class LocalTerrain {
    private LocalTerrain() {
    }

    private static final int RADIUS = 4;
    private static final int[] OFFSETS = {2, 1, 0, -1, -2};
    private static final char[] ARROWS = {'→', '↘', '↓', '↙', '←', '↖', '↑', '↗'};

    public static JsonObject snapshot() {
        Minecraft mc = Minecraft.getInstance();
        LocalPlayer player = mc.player;
        ClientLevel level = mc.level;
        if (player == null || level == null) {
            throw Errors.notLoaded("the player is not in a world");
        }
        BlockPos feet = player.blockPosition();
        int baseY = feet.getY();
        JsonArray layers = new JsonArray();
        for (int dy : OFFSETS) {
            JsonArray rows = new JsonArray();
            for (int dz = -RADIUS; dz <= RADIUS; dz++) {
                StringBuilder row = new StringBuilder(9);
                for (int dx = -RADIUS; dx <= RADIUS; dx++) {
                    BlockPos pos = new BlockPos(feet.getX() + dx, baseY + dy, feet.getZ() + dz);
                    row.append(symbol(level, pos));
                }
                rows.add(row.toString());
            }
            layers.add(rows);
        }
        JsonObject out = Json.ok();
        out.addProperty("y", baseY);
        out.add("offsets", Json.intArray(OFFSETS[0], OFFSETS[1], OFFSETS[2], OFFSETS[3], OFFSETS[4]));
        out.add("origin", Json.intArray(feet.getX() - RADIUS, feet.getZ() - RADIUS));
        out.addProperty("size", 9);
        out.addProperty("legend", " =air +=passable ~=still-fluid arrows=flow .=up x=down *=solid");
        out.add("layers", layers);
        return out;
    }

    private static char symbol(ClientLevel level, BlockPos pos) {
        if (!level.hasChunkAt(pos)) {
            return ' ';
        }
        BlockState state = level.getBlockState(pos);
        if (state.isAir()) {
            return ' ';
        }
        if (state.getBlock() instanceof net.minecraft.world.level.block.BubbleColumnBlock) {
            return state.getValue(net.minecraft.world.level.block.BubbleColumnBlock.DRAG_DOWN) ? 'x' : '.';
        }
        FluidState fluid = state.getFluidState();
        if (!fluid.isEmpty()) {
            if (fluid.isSource()) {
                return '~';
            }
            Vec3 flow = fluid.getFlow(level, pos);
            if (flow.y > 0.10) {
                return '.';
            }
            if (flow.y < -0.10) {
                return 'x';
            }
            if (flow.lengthSqr() < 1.0e-6) {
                return '~';
            }
            double angle = Math.atan2(flow.z, flow.x);
            int sector = (int) Math.round(angle / (Math.PI / 4.0)) & 7;
            return ARROWS[sector];
        }
        VoxelShape shape = state.getCollisionShape(level, pos);
        if (shape.isEmpty()) {
            return '+';
        }
        // VoxelShape.bounds() is the union box and is full-sized for stairs.
        return state.isCollisionShapeFullBlock(level, pos) ? '*' : '+';
    }
}
