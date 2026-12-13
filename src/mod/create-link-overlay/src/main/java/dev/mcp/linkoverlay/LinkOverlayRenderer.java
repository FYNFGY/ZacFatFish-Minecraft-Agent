package dev.mcp.linkoverlay;

import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.blaze3d.vertex.DefaultVertexFormat;
import com.mojang.blaze3d.vertex.PoseStack;
import com.mojang.blaze3d.vertex.VertexConsumer;
import com.mojang.blaze3d.vertex.VertexFormat;
import com.simibubi.create.AllSpecialTextures;
import dev.ryanhcode.sable.sublevel.ClientSubLevel;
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

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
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
    private static final float LINE_WIDTH = 3.0F;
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
        // AFTER_ENTITIES has a stable, non-null PoseStack in NeoForge 21.1.
        if (event.getStage() != RenderLevelStageEvent.Stage.AFTER_ENTITIES) {
            return;
        }

        if (StressOverlay.active()) {
            renderStress(event);
            return;
        }

        if (ItemPathOverlay.active()) {
            renderItemPath(event);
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

            // Group boxes by sub-level. Main-level boxes use an empty group key.
            Map<ClientSubLevel, List<LinkOverlayClient.LinkRef>> groups = new LinkedHashMap<>();
            for (LinkOverlayClient.LinkRef ref : highlights) {
                groups.computeIfAbsent(ref.subLevel(), ignored -> new ArrayList<>()).add(ref);
            }

            for (Map.Entry<ClientSubLevel, List<LinkOverlayClient.LinkRef>> entry : groups.entrySet()) {
                ClientSubLevel subLevel = entry.getKey();
                pose.pushPose();
                if (subLevel != null) {
                    SableCompat.applyRenderPose(pose, subLevel, partialTick);
                }
                for (LinkOverlayClient.LinkRef ref : entry.getValue()) {
                    drawBox(pose, lines, faces, ref);
                }
                pose.popPose();
            }

            // A line from the selected link to every other same-frequency link. The line takes the
            // colour of the endpoint it points at, matching that endpoint's box.
            Vec3 from = LinkOverlayClient.worldCenter(selected, partialTick);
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
                                LinkOverlayClient.LinkRef ref) {
        float[] color = colorOf(ref);
        drawPosBox(pose, lines, faces, ref.pos(), color[0], color[1], color[2]);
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

            // Blue stress-network tree; enough width to read through walls.
            for (StressOverlay.Edge edge : StressOverlay.edges()) {
                drawLine(pose, lines, Vec3.atCenterOf(edge.from()), Vec3.atCenterOf(edge.to()),
                        0.15F, 0.45F, 1.0F);
            }

            // Consumer load points are yellow; providers get a green marker.
            for (StressOverlay.Endpoint consumer : StressOverlay.consumers()) {
                drawDot(pose, faces, consumer.pos(), 1.0F, 0.85F, 0.05F);
            }
            for (StressOverlay.Endpoint provider : StressOverlay.providers()) {
                drawDot(pose, faces, provider.pos(), 0.1F, 1.0F, 0.25F);
            }

            buffers.endBatch(SELECTION_FACES);
            buffers.endBatch(OVERLAY_LINES);

            for (StressOverlay.Endpoint endpoint : StressOverlay.providers()) {
                drawLabel(pose, buffers, mc, camera, endpoint);
            }
            for (StressOverlay.Endpoint endpoint : StressOverlay.consumers()) {
                drawLabel(pose, buffers, mc, camera, endpoint);
            }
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

    private static void renderItemPath(RenderLevelStageEvent event) {
        Minecraft mc = Minecraft.getInstance();
        if (mc.level == null) {
            return;
        }
        PoseStack pose = event.getPoseStack();
        if (pose == null) {
            return;
        }

        float progress = ItemPathOverlay.progress();
        float revealedDepth = ItemPathOverlay.maxDepth() * progress;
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

            // Yellow simulation trail; branches are independent and appear together by depth.
            for (ItemPathOverlay.Edge edge : ItemPathOverlay.edges()) {
                if (edge.depth() > revealedDepth) {
                    continue;
                }
                Vec3 from = Vec3.atCenterOf(edge.from());
                Vec3 to = Vec3.atCenterOf(edge.to());
                drawLine(pose, lines, from, to, 1.0F, 0.85F, 0.1F);
            }

            // Blue node dots at every visited handler.
            for (ItemPathOverlay.Node node : ItemPathOverlay.nodes()) {
                if (node.depth() > revealedDepth) {
                    continue;
                }
                AABB dot = new AABB(node.pos()).inflate(-0.38);
                LevelRenderer.renderLineBox(pose, lines, dot, 0.2F, 0.55F, 1.0F, 1.0F);
                drawFaces(pose, faces, dot, 0.2F, 0.55F, 1.0F);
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

    private static void drawDot(PoseStack pose, VertexConsumer faces,
                                net.minecraft.core.BlockPos pos,
                                float red, float green, float blue) {
        AABB dot = new AABB(pos).inflate(-0.36);
        drawFaces(pose, faces, dot, red, green, blue);
    }

    private static void drawLabel(PoseStack pose, MultiBufferSource.BufferSource buffers,
                                  Minecraft mc, Vec3 camera, StressOverlay.Endpoint label) {
        Vec3 at = Vec3.atCenterOf(label.pos()).add(0.0, 1.15, 0.0);
        pose.pushPose();
        pose.translate(at.x - camera.x, at.y - camera.y, at.z - camera.z);
        pose.mulPose(mc.gameRenderer.getMainCamera().rotation());
        pose.scale(-0.025F, -0.025F, 0.025F);
        int width = mc.font.width(label.text());
        mc.font.drawInBatch(label.text(), -width / 2.0F, 0.0F,
                0xFF000000 | label.color(), false, pose.last().pose(), buffers,
                Font.DisplayMode.SEE_THROUGH, 0x40000000, 0xF000F0);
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
        double x0 = box.minX;
        double y0 = box.minY;
        double z0 = box.minZ;
        double x1 = box.maxX;
        double y1 = box.maxY;
        double z1 = box.maxZ;

        // Down, up, north, south, west, east. Winding is not important because the type has NO_CULL.
        quad(pose, consumer, x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1,
                0.0F, -1.0F, 0.0F, red, green, blue);
        quad(pose, consumer, x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0,
                0.0F, 1.0F, 0.0F, red, green, blue);
        quad(pose, consumer, x0, y1, z0, x1, y1, z0, x1, y0, z0, x0, y0, z0,
                0.0F, 0.0F, -1.0F, red, green, blue);
        quad(pose, consumer, x1, y1, z1, x0, y1, z1, x0, y0, z1, x1, y0, z1,
                0.0F, 0.0F, 1.0F, red, green, blue);
        quad(pose, consumer, x0, y1, z1, x0, y1, z0, x0, y0, z0, x0, y0, z1,
                -1.0F, 0.0F, 0.0F, red, green, blue);
        quad(pose, consumer, x1, y1, z0, x1, y1, z1, x1, y0, z1, x1, y0, z0,
                1.0F, 0.0F, 0.0F, red, green, blue);
    }

    private static void quad(PoseStack pose, VertexConsumer consumer,
                             double x0, double y0, double z0,
                             double x1, double y1, double z1,
                             double x2, double y2, double z2,
                             double x3, double y3, double z3,
                             float nx, float ny, float nz,
                             float red, float green, float blue) {
        vertex(pose, consumer, x0, y0, z0, 0.0F, 0.0F, nx, ny, nz, red, green, blue);
        vertex(pose, consumer, x1, y1, z1, 1.0F, 0.0F, nx, ny, nz, red, green, blue);
        vertex(pose, consumer, x2, y2, z2, 1.0F, 1.0F, nx, ny, nz, red, green, blue);
        vertex(pose, consumer, x3, y3, z3, 0.0F, 1.0F, nx, ny, nz, red, green, blue);
    }

    private static void vertex(PoseStack pose, VertexConsumer consumer,
                               double x, double y, double z, float u, float v,
                               float nx, float ny, float nz,
                               float red, float green, float blue) {
        consumer.addVertex(pose.last(), (float) x, (float) y, (float) z)
                .setColor(red, green, blue, FACE_ALPHA)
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
