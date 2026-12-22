package dev.mcp.linkoverlay;

import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.blaze3d.vertex.DefaultVertexFormat;
import com.mojang.blaze3d.vertex.PoseStack;
import com.mojang.blaze3d.vertex.VertexConsumer;
import com.mojang.blaze3d.vertex.VertexFormat;
import com.simibubi.create.AllSpecialTextures;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.renderer.LevelRenderer;
import net.minecraft.client.renderer.MultiBufferSource;
import net.minecraft.client.renderer.RenderStateShard;
import net.minecraft.client.renderer.RenderType;
import net.minecraft.client.renderer.texture.OverlayTexture;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.Vec3;
import net.neoforged.neoforge.client.event.RenderLevelStageEvent;

import java.util.List;
import java.util.OptionalDouble;

/**
 * Draws Create-style selection outlines for the scanned links, plus connection lines from the
 * selected link to every other same-frequency link.
 *
 * <p>Both the face overlay (Create's {@code SELECTION} texture) and the line boxes use render
 * types with {@code NO_DEPTH_TEST}; this is what makes the diagnostics readable through walls.
 * Blocks on Sable/Aeronautics sub-levels are transformed by the sub-level's render pose, so the
 * boxes and connection endpoints follow moving structures.</p>
 */
public final class LinkOverlayRenderer {
    private static final float LINE_WIDTH = 6.0F;
    private static final float FACE_ALPHA = 0.30F;

    /** Depth-independent line type for box edges and connection lines. */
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

    /** Depth-independent entity-style faces using Create's own selection texture. */
    private static final RenderType SELECTION_FACES = RenderType.create(
            "create_link_overlay_faces",
            DefaultVertexFormat.NEW_ENTITY,
            VertexFormat.Mode.QUADS,
            1536,
            RenderType.CompositeState.builder()
                    .setShaderState(RenderStateShard.RENDERTYPE_ENTITY_TRANSLUCENT_SHADER)
                    .setTextureState(new RenderStateShard.TextureStateShard(
                            AllSpecialTextures.SELECTION.getLocation(), false, false))
                    .setTransparencyState(RenderStateShard.TRANSLUCENT_TRANSPARENCY)
                    .setCullState(RenderStateShard.NO_CULL)
                    .setLightmapState(RenderStateShard.LIGHTMAP)
                    .setOverlayState(RenderStateShard.OVERLAY)
                    .setWriteMaskState(RenderStateShard.COLOR_WRITE)
                    .setDepthTestState(RenderStateShard.NO_DEPTH_TEST)
                    .createCompositeState(false));

    private LinkOverlayRenderer() {
    }

    public static void onRenderLevel(RenderLevelStageEvent event) {
        // After block entities (mechanical arms, belts), so they cannot cover the overlay.
        if (event.getStage() != RenderLevelStageEvent.Stage.AFTER_BLOCK_ENTITIES) {
            return;
        }

        if (StressOverlay.active()) {
            renderStress(event);
            return;
        }

        List<LinkOverlayClient.LinkRef> highlights = LinkOverlayClient.highlights();
        LinkOverlayClient.LinkRef selected = LinkOverlayClient.target();
        if (highlights.isEmpty() || selected == null) {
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

        float partialTick = event.getPartialTick().getGameTimeDeltaPartialTick(false);
        Vec3 camera = event.getCamera().getPosition();
        MultiBufferSource.BufferSource buffers = mc.renderBuffers().bufferSource();
        VertexConsumer lines = buffers.getBuffer(OVERLAY_LINES);
        VertexConsumer faces = buffers.getBuffer(SELECTION_FACES);

        RenderSystem.disableDepthTest();
        RenderSystem.depthMask(false);
        RenderSystem.enableBlend();
        RenderSystem.defaultBlendFunc();
        RenderSystem.disableCull();
        RenderSystem.lineWidth(LINE_WIDTH);
        try {
            pose.pushPose();
            pose.translate(-camera.x, -camera.y, -camera.z);

            // Draw every box at its current world-space center. This intentionally avoids a
            // sub-level-only matrix path: world centers already include Sable's render pose and
            // remain visible even if the block is on a moving Aeronautics structure.
            Vec3 hint = LinkOverlayClient.targetHint();
            for (LinkOverlayClient.LinkRef ref : highlights) {
                if (ref.subLevel() != null) {
                    // Reproduce Sable's block-entity matrix exactly:
                    // transformation = translate(position - camera) * rotate * scale, then
                    // translate by (localBlockPos - rotationPoint).
                    PoseStack local = new PoseStack();
                    local.mulPose(SableCompat.renderTransformation(ref.subLevel(), camera));
                    Vec3 rotationPoint = SableCompat.rotationPoint(ref.subLevel());
                    local.translate(
                            ref.pos().getX() - rotationPoint.x,
                            ref.pos().getY() - rotationPoint.y,
                            ref.pos().getZ() - rotationPoint.z);
                    drawBox(local, lines, faces, ref, new Vec3(0.5, 0.5, 0.5));
                    // Sable's exact local transform already places the box at the dynamic
                    // structure's current world position. Do not also draw an axis-aligned
                    // main-world box here: that was the duplicate parallel-to-world box.
                    continue;
                }
                Vec3 center = LinkOverlayClient.worldCenter(ref, partialTick);
                if (ref.equals(selected) && hint != null && hint.distanceToSqr(center) > 4.0) {
                    // Main-world fail-safe only; Sable hits use plot-local coordinates.
                    drawBox(pose, lines, faces, ref, hint);
                }
                drawBox(pose, lines, faces, ref, center);
            }

            // A line from the selected link to every other same-frequency link. The line takes the
            // colour of the endpoint it points at, matching that endpoint's box.
            Vec3 from = hint != null && selected != null ? hint : LinkOverlayClient.worldCenter(selected, partialTick);
            for (LinkOverlayClient.LinkRef ref : highlights) {
                if (ref.equals(selected)) {
                    continue;
                }
                Vec3 to = LinkOverlayClient.worldCenter(ref, partialTick);
                float[] color = colorOf(ref);
                drawLine(pose, lines, from, to, color[0], color[1], color[2]);
            }
        } finally {
            buffers.endBatch(SELECTION_FACES);
            buffers.endBatch(OVERLAY_LINES);
            pose.popPose();
            RenderSystem.lineWidth(1.0F);
            RenderSystem.enableCull();
            RenderSystem.disableBlend();
            RenderSystem.depthMask(true);
            RenderSystem.enableDepthTest();
        }
    }

    private static void drawBox(PoseStack pose, VertexConsumer lines, VertexConsumer faces,
                                LinkOverlayClient.LinkRef ref, Vec3 center) {
        float[] color = colorOf(ref);
        AABB box = new AABB(
                center.x - 0.5, center.y - 0.5, center.z - 0.5,
                center.x + 0.5, center.y + 0.5, center.z + 0.5).inflate(0.003);
        LevelRenderer.renderLineBox(pose, lines, box, color[0], color[1], color[2], 1.0F);
        drawFaces(pose, faces, box, color[0], color[1], color[2]);
    }

    private static void drawPosBox(PoseStack pose, VertexConsumer lines, VertexConsumer faces,
                                   net.minecraft.core.BlockPos pos,
                                   float red, float green, float blue) {
        AABB box = new AABB(pos).inflate(0.003);
        LevelRenderer.renderLineBox(pose, lines, box, red, green, blue, 1.0F);
        drawFaces(pose, faces, box, red, green, blue);
    }

    private static void renderStress(RenderLevelStageEvent event) {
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
        VertexConsumer faces = buffers.getBuffer(SELECTION_FACES);

        RenderSystem.disableDepthTest();
        RenderSystem.depthMask(false);
        RenderSystem.enableBlend();
        RenderSystem.defaultBlendFunc();
        RenderSystem.disableCull();
        RenderSystem.lineWidth(LINE_WIDTH);
        try {
            pose.pushPose();
            pose.translate(-camera.x, -camera.y, -camera.z);

            // Stress-network transmission edges use a green-to-red speed gradient.
            for (StressOverlay.Edge edge : StressOverlay.edges()) {
                float[] color = speedColor(edge.speed());
                drawLine(pose, lines, Vec3.atCenterOf(edge.from()), Vec3.atCenterOf(edge.to()),
                        color[0], color[1], color[2]);
            }

            // Consumer load points are yellow; providers get a green marker.
            // Chain drive: two endpoints plus the connecting line, not a dot on every chain block.
            for (Vec3 chain : StressOverlay.chainDots()) {
                drawDot(pose, lines, faces, chain, 0.15F, 0.45F, 1.0F);
            }
            // Individual nodes keep their own dot; only the numeric labels are aggregated.
            for (Vec3 consumer : StressOverlay.consumerDots()) {
                drawDot(pose, lines, faces, consumer, 1.0F, 1.0F, 0.0F);
            }
            for (Vec3 provider : StressOverlay.providerDots()) {
                drawDot(pose, lines, faces, provider, 0.0F, 1.0F, 0.0F);
            }

            buffers.endBatch(SELECTION_FACES);
            buffers.endBatch(OVERLAY_LINES);

            for (StressOverlay.Endpoint endpoint : StressOverlay.providers()) {
                drawLabel(pose, buffers, mc, camera, endpoint);
            }
            for (StressOverlay.Endpoint endpoint : StressOverlay.consumers()) {
                drawLabel(pose, buffers, mc, camera, endpoint);
            }
            // Force the SEE_THROUGH font batch out on the same frame.
            buffers.endBatch();
        } finally {
            // The batches above were already flushed before text; endBatch is idempotent.
            buffers.endBatch(SELECTION_FACES);
            buffers.endBatch(OVERLAY_LINES);
            pose.popPose();
            RenderSystem.lineWidth(1.0F);
            RenderSystem.enableCull();
            RenderSystem.disableBlend();
            RenderSystem.depthMask(true);
            RenderSystem.enableDepthTest();
        }
    }

    private static float[] speedColor(float speed) {
        float t = Math.max(0.0F, Math.min(1.0F, Math.abs(speed) / 256.0F));
        if (t < 0.5F) {
            // green -> yellow
            return new float[]{t * 2.0F, 1.0F, 0.0F};
        }
        // yellow -> red
        return new float[]{1.0F, 2.0F * (1.0F - t), 0.0F};
    }

    private static void drawDot(PoseStack pose, VertexConsumer lines, VertexConsumer faces,
                                Vec3 center, float red, float green, float blue) {
        AABB dot = new AABB(
                center.x - 0.26, center.y - 0.26, center.z - 0.26,
                center.x + 0.26, center.y + 0.26, center.z + 0.26);
        drawFaces(pose, faces, dot, red, green, blue, 1.0F);
        LevelRenderer.renderLineBox(pose, lines, dot.inflate(0.012), red, green, blue, 1.0F);
    }

    private static void drawLabel(PoseStack pose, MultiBufferSource.BufferSource buffers,
                                  Minecraft mc, Vec3 camera, StressOverlay.Endpoint label) {
        Vec3 at = label.center().add(0.0, 2.2, 0.0);
        pose.pushPose();
        // The caller already translated the world pose by -camera. Do not subtract it twice.
        pose.translate(at.x, at.y, at.z);
        pose.mulPose(mc.gameRenderer.getMainCamera().rotation());
        pose.scale(0.05F, -0.05F, 0.05F);
        int width = mc.font.width(label.text());
        mc.font.drawInBatch(label.text(), -width / 2.0F, 0.0F,
                0xFF000000 | label.color(), true, pose.last().pose(), buffers,
                Font.DisplayMode.SEE_THROUGH, 0, 0xF000F0);
        pose.popPose();
    }

    private static float[] colorOf(LinkOverlayClient.LinkRef ref) {
        if (ref.signalActive()) {
            return ref.receiver()
                    ? new float[]{1.0F, 0.9F, 0.05F}   // receiver with input: yellow
                    : new float[]{0.75F, 0.15F, 1.0F};  // transmitter with input: purple
        }
        return ref.receiver()
                ? new float[]{0.0F, 1.0F, 0.1F}         // receiver idle: green
                : new float[]{1.0F, 0.05F, 0.05F};      // transmitter idle: red
    }

    private static void drawFaces(PoseStack pose, VertexConsumer consumer, AABB box,
                                  float red, float green, float blue) {
        drawFaces(pose, consumer, box, red, green, blue, FACE_ALPHA);
    }

    private static void drawFaces(PoseStack pose, VertexConsumer consumer, AABB box,
                                  float red, float green, float blue, float alpha) {
        double x0 = box.minX;
        double y0 = box.minY;
        double z0 = box.minZ;
        double x1 = box.maxX;
        double y1 = box.maxY;
        double z1 = box.maxZ;

        // Down, up, north, south, west, east. Winding is not important because the type has NO_CULL.
        quad(pose, consumer, x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1,
                0.0F, -1.0F, 0.0F, red, green, blue, alpha);
        quad(pose, consumer, x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0,
                0.0F, 1.0F, 0.0F, red, green, blue, alpha);
        quad(pose, consumer, x0, y1, z0, x1, y1, z0, x1, y0, z0, x0, y0, z0,
                0.0F, 0.0F, -1.0F, red, green, blue, alpha);
        quad(pose, consumer, x1, y1, z1, x0, y1, z1, x0, y0, z1, x1, y0, z1,
                0.0F, 0.0F, 1.0F, red, green, blue, alpha);
        quad(pose, consumer, x0, y1, z1, x0, y1, z0, x0, y0, z0, x0, y0, z1,
                -1.0F, 0.0F, 0.0F, red, green, blue, alpha);
        quad(pose, consumer, x1, y1, z0, x1, y1, z1, x1, y0, z1, x1, y0, z0,
                1.0F, 0.0F, 0.0F, red, green, blue, alpha);
    }

    private static void quad(PoseStack pose, VertexConsumer consumer,
                             double x0, double y0, double z0,
                             double x1, double y1, double z1,
                             double x2, double y2, double z2,
                             double x3, double y3, double z3,
                             float nx, float ny, float nz,
                             float red, float green, float blue, float alpha) {
        vertex(pose, consumer, x0, y0, z0, 0.0F, 0.0F, nx, ny, nz, red, green, blue, alpha);
        vertex(pose, consumer, x1, y1, z1, 1.0F, 0.0F, nx, ny, nz, red, green, blue, alpha);
        vertex(pose, consumer, x2, y2, z2, 1.0F, 1.0F, nx, ny, nz, red, green, blue, alpha);
        vertex(pose, consumer, x3, y3, z3, 0.0F, 1.0F, nx, ny, nz, red, green, blue, alpha);
    }

    private static void vertex(PoseStack pose, VertexConsumer consumer,
                               double x, double y, double z, float u, float v,
                               float nx, float ny, float nz,
                               float red, float green, float blue, float alpha) {
        consumer.addVertex(pose.last(), (float) x, (float) y, (float) z)
                .setColor(red, green, blue, alpha)
                .setUv(u, v)
                .setUv2(0xF000F0, 0)
                .setNormal(pose.last(), nx, ny, nz)
                .setOverlay(OverlayTexture.NO_OVERLAY);
    }

    private static void drawLine(PoseStack pose, VertexConsumer consumer, Vec3 from, Vec3 to,
                                 float red, float green, float blue) {
        consumer.addVertex(pose.last(), (float) from.x, (float) from.y, (float) from.z)
                .setColor(red, green, blue, 1.0F)
                .setNormal(0.0F, 1.0F, 0.0F);
        consumer.addVertex(pose.last(), (float) to.x, (float) to.y, (float) to.z)
                .setColor(red, green, blue, 1.0F)
                .setNormal(0.0F, 1.0F, 0.0F);
    }
}
