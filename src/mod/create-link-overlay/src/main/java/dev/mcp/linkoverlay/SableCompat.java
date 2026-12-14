package dev.mcp.linkoverlay;

import com.mojang.blaze3d.vertex.PoseStack;
import dev.ryanhcode.sable.api.sublevel.ClientSubLevelContainer;
import dev.ryanhcode.sable.api.sublevel.SubLevelContainer;
import dev.ryanhcode.sable.Sable;
import dev.ryanhcode.sable.sublevel.ClientSubLevel;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.phys.Vec3;
import net.neoforged.fml.ModList;
import org.joml.Matrix4d;
import org.joml.Matrix4f;

import java.util.List;

/**
 * Optional Sable/Create Aeronautics bridge.
 *
 * <p>Blocks on a Sable sub-level live in their own {@link ClientLevel}. Their local block positions
 * have to be transformed by {@link ClientSubLevel#renderPose(float)} before they can be drawn in the
 * main world. Keeping the bridge in one class means the normal (non-Aeronautics) path does not need
 * any Sable class to be initialised.</p>
 */
public final class SableCompat {
    private SableCompat() {
    }

    public static boolean isLoaded() {
        return ModList.get().isLoaded("sable");
    }

    public static List<ClientSubLevel> subLevels(ClientLevel level) {
        if (!isLoaded()) {
            return List.of();
        }
        SubLevelContainer container = SubLevelContainer.getContainer(level);
        if (container instanceof ClientSubLevelContainer client) {
            return client.getAllSubLevels();
        }
        return List.of();
    }

    /**
     * Sable stores sub-level chunks in the main ClientLevel's chunk source, so a block-entity
     * lookup at plot coordinates can return a sub-level block with a null-looking owner. Ask
     * Sable explicitly before treating it as a main-world block.
     */
    public static ClientSubLevel subLevelOf(BlockEntity entity) {
        if (!isLoaded()) {
            return null;
        }
        var access = Sable.HELPER.getContainingClient(entity);
        return access instanceof ClientSubLevel subLevel ? subLevel : null;
    }

    public static Vec3 worldCenter(ClientSubLevel subLevel, BlockPos localPos, float partialTick) {
        return subLevel.renderPose(partialTick)
                .transformPosition(Vec3.atCenterOf(localPos));
    }

    public static BlockPos inverseLocal(ClientSubLevel subLevel, Vec3 worldPos, float partialTick) {
        return BlockPos.containing(subLevel.renderPose(partialTick).transformPositionInverse(worldPos));
    }

    public static Vec3 rotationPoint(ClientSubLevel subLevel) {
        var point = subLevel.renderPose().rotationPoint();
        return new Vec3(point.x(), point.y(), point.z());
    }

    /**
     * Exact transform used by Sable's block-entity render dispatcher:
     * {@code translate(position - camera) * rotate * scale}.
     */
    public static Matrix4f renderTransformation(ClientSubLevel subLevel, Vec3 camera) {
        return subLevel.getRenderData().getTransformation(camera.x, camera.y, camera.z);
    }

    public static void applyRenderPose(PoseStack pose, ClientSubLevel subLevel, float partialTick) {
        Matrix4d matrix = new Matrix4d();
        subLevel.renderPose(partialTick).bakeIntoMatrix(matrix);
        pose.mulPose(new Matrix4f(matrix));
    }
}
