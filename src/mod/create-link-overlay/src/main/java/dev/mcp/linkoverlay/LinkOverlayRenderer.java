package dev.mcp.linkoverlay;

import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.blaze3d.vertex.DefaultVertexFormat;
import com.mojang.blaze3d.vertex.PoseStack;
import com.mojang.blaze3d.vertex.VertexConsumer;
import com.mojang.blaze3d.vertex.VertexFormat;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.LevelRenderer;
import net.minecraft.client.renderer.MultiBufferSource;
import net.minecraft.client.renderer.RenderStateShard;
import net.minecraft.client.renderer.RenderType;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.Vec3;
import net.neoforged.neoforge.client.event.RenderLevelStageEvent;

import java.util.List;
import java.util.OptionalDouble;

/**
 * Draws scan results as depth-independent boxes.
 *
 * <p>Create's own outlines use depth-tested lines; this addon deliberately uses a custom
 * render type whose depth state is {@code always}, so a link behind a wall is still visible.
 * The custom line state also makes the outline three times thicker than vanilla's 1 px.</p>
 */
public final class LinkOverlayRenderer {
    private static final float LINE_WIDTH = 3.0F;

    /** Depth-independent, 3 px thick line type for the link boxes. */
    private static final RenderType OVERLAY_LINES = RenderType.create(
            "create_link_overlay_lines",
            DefaultVertexFormat.POSITION_COLOR_NORMAL,
            VertexFormat.Mode.LINES,
            1536,
            RenderType.CompositeState.builder()
                    .setShaderState(RenderStateShard.RENDERTYPE_LINES_SHADER)
                    .setLineState(new RenderStateShard.LineStateShard(OptionalDouble.of(LINE_WIDTH)))
                    .setLayeringState(RenderStateShard.VIEW_OFFSET_Z_LAYERING)
                    .setTransparencyState(RenderStateShard.TRANSLUCENT_TRANSPARENCY)
                    .setOutputState(RenderStateShard.ITEM_ENTITY_TARGET)
                    .setWriteMaskState(RenderStateShard.COLOR_WRITE)
                    .setCullState(RenderStateShard.NO_CULL)
                    .setDepthTestState(RenderStateShard.NO_DEPTH_TEST)
                    .createCompositeState(false));

    private LinkOverlayRenderer() {
    }

    public static void onRenderLevel(RenderLevelStageEvent event) {
        // AFTER_ENTITIES has a stable, non-null PoseStack in NeoForge 21.1.
        if (event.getStage() != RenderLevelStageEvent.Stage.AFTER_ENTITIES) {
            return;
        }

        List<LinkOverlayClient.Highlight> highlights = LinkOverlayClient.highlights();
        if (highlights.isEmpty()) {
            return;
        }

        Minecraft mc = Minecraft.getInstance();
        if (mc.level == null) {
            return;
        }

        PoseStack pose = event.getPoseStack();
        if (pose == null) {
            return;
        }

        Vec3 camera = event.getCamera().getPosition();
        MultiBufferSource.BufferSource buffers = mc.renderBuffers().bufferSource();
        VertexConsumer lines = buffers.getBuffer(OVERLAY_LINES);

        RenderSystem.disableDepthTest();
        RenderSystem.depthMask(false);
        RenderSystem.enableBlend();
        RenderSystem.defaultBlendFunc();
        RenderSystem.disableCull();
        RenderSystem.lineWidth(LINE_WIDTH);
        try {
            pose.pushPose();
            pose.translate(-camera.x, -camera.y, -camera.z);
            for (LinkOverlayClient.Highlight highlight : highlights) {
                if (!mc.level.hasChunkAt(highlight.pos())) {
                    continue;
                }
                AABB box = new AABB(highlight.pos()).inflate(0.003);
                if (highlight.receiver()) {
                    // Input/receiver: green.
                    LevelRenderer.renderLineBox(pose, lines, box, 0.0F, 1.0F, 0.1F, 1.0F);
                } else {
                    // Output/transmitter: red.
                    LevelRenderer.renderLineBox(pose, lines, box, 1.0F, 0.05F, 0.05F, 1.0F);
                }
            }
        } finally {
            buffers.endBatch(OVERLAY_LINES);
            RenderSystem.lineWidth(1.0F);
            RenderSystem.enableCull();
            RenderSystem.disableBlend();
            RenderSystem.depthMask(true);
            RenderSystem.enableDepthTest();
            pose.popPose();
        }
    }
}
