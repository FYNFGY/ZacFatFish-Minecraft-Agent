package dev.mcp.linkoverlay;

import com.mojang.blaze3d.platform.InputConstants;
import com.simibubi.create.content.redstone.link.LinkBehaviour;
import com.simibubi.create.content.redstone.link.RedstoneLinkBlock;
import com.simibubi.create.content.redstone.link.RedstoneLinkBlockEntity;
import net.minecraft.ChatFormatting;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.Component;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.HitResult;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.neoforge.client.event.ClientTickEvent;
import net.neoforged.neoforge.client.event.RegisterKeyMappingsEvent;
import net.neoforged.neoforge.common.NeoForge;
import org.lwjgl.glfw.GLFW;

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * Client-side scan state and key handling.
 *
 * <p>The frequency key is read reflectively because Create's {@code Couple} type lives in a
 * separate Catnip artifact. We only need equality, so avoiding a compile-time Catnip dependency
 * keeps this addon small and resilient to Create patch releases.</p>
 */
public final class LinkOverlayClient {
    public static final String MODID = LinkOverlayMod.MODID;
    private static final int RADIUS = 16;
    private static final long HIGHLIGHT_MS = 30_000L;

    public static final KeyMapping SCAN_KEY = new KeyMapping(
            "key.create_link_overlay.scan",
            InputConstants.Type.KEYSYM,
            GLFW.GLFW_KEY_EQUAL,
            "key.categories.create_link_overlay");

    private static final List<Highlight> HIGHLIGHTS = new ArrayList<>();
    private static long expiresAt;
    private static Method networkKeyMethod;

    private LinkOverlayClient() {
    }

    public static void init(IEventBus modBus) {
        modBus.addListener(LinkOverlayClient::registerKeys);
        NeoForge.EVENT_BUS.addListener(LinkOverlayClient::onClientTick);
        NeoForge.EVENT_BUS.addListener(LinkOverlayRenderer::onRenderLevel);
    }

    private static void registerKeys(RegisterKeyMappingsEvent event) {
        event.register(SCAN_KEY);
    }

    private static void onClientTick(ClientTickEvent.Post event) {
        Minecraft mc = Minecraft.getInstance();
        if (mc.player == null || mc.level == null) {
            HIGHLIGHTS.clear();
            return;
        }
        while (SCAN_KEY.consumeClick()) {
            scan(mc);
        }
        if (System.currentTimeMillis() > expiresAt) {
            HIGHLIGHTS.clear();
        }
    }

    private static void scan(Minecraft mc) {
        HIGHLIGHTS.clear();
        expiresAt = 0L;

        if (!(mc.hitResult instanceof BlockHitResult hit) || hit.getType() != HitResult.Type.BLOCK) {
            message(mc, "message.create_link_overlay.no_target", ChatFormatting.YELLOW);
            return;
        }

        BlockPos center = hit.getBlockPos();
        BlockState targetState = mc.level.getBlockState(center);
        BlockEntity targetEntity = mc.level.getBlockEntity(center);
        if (!(targetState.getBlock() instanceof RedstoneLinkBlock)
                || !(targetEntity instanceof RedstoneLinkBlockEntity targetLink)) {
            message(mc, "message.create_link_overlay.no_target", ChatFormatting.YELLOW);
            return;
        }

        Object targetChannel = channelOf(targetLink);
        if (targetChannel == null) {
            message(mc, "message.create_link_overlay.no_channel", ChatFormatting.YELLOW);
            return;
        }

        BlockPos min = center.offset(-RADIUS, -RADIUS, -RADIUS);
        BlockPos max = center.offset(RADIUS, RADIUS, RADIUS);
        for (BlockPos pos : BlockPos.betweenClosed(min, max)) {
            if (!mc.level.hasChunkAt(pos)) {
                continue;
            }
            BlockState state = mc.level.getBlockState(pos);
            if (!(state.getBlock() instanceof RedstoneLinkBlock)) {
                continue;
            }
            BlockEntity entity = mc.level.getBlockEntity(pos);
            if (!(entity instanceof RedstoneLinkBlockEntity linkEntity)) {
                continue;
            }
            Object channel = channelOf(linkEntity);
            if (!Objects.equals(targetChannel, channel)) {
                continue;
            }
            // Create calls the network-receiving side the "receiver". Treat it as the green
            // input side; the transmitter is the red output side.
            boolean receiver = state.getValue(RedstoneLinkBlock.RECEIVER);
            HIGHLIGHTS.add(new Highlight(pos.immutable(), receiver));
        }

        if (HIGHLIGHTS.isEmpty()) {
            message(mc, "message.create_link_overlay.none", ChatFormatting.GRAY);
            return;
        }
        expiresAt = System.currentTimeMillis() + HIGHLIGHT_MS;
        mc.player.displayClientMessage(
                Component.translatable("message.create_link_overlay.found", HIGHLIGHTS.size())
                        .withStyle(ChatFormatting.AQUA),
                true);
    }

    private static Object channelOf(RedstoneLinkBlockEntity entity) {
        try {
            LinkBehaviour link = entity.getBehaviour(LinkBehaviour.TYPE);
            if (link == null) {
                return null;
            }
            if (networkKeyMethod == null) {
                networkKeyMethod = LinkBehaviour.class.getMethod("getNetworkKey");
            }
            return networkKeyMethod.invoke(link);
        } catch (ReflectiveOperationException | RuntimeException ignored) {
            return null;
        }
    }

    private static void message(Minecraft mc, String key, ChatFormatting color) {
        if (mc.player != null) {
            mc.player.displayClientMessage(Component.translatable(key).withStyle(color), true);
        }
    }

    public static List<Highlight> highlights() {
        if (System.currentTimeMillis() > expiresAt) {
            HIGHLIGHTS.clear();
        }
        return new ArrayList<>(HIGHLIGHTS);
    }

    public record Highlight(BlockPos pos, boolean receiver) {
    }
}
