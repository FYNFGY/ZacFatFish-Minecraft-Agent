package dev.mcp.linkoverlay;

import com.mojang.blaze3d.platform.InputConstants;
import com.simibubi.create.content.kinetics.base.KineticBlockEntity;
import com.simibubi.create.content.kinetics.gauge.StressGaugeBlockEntity;
import com.simibubi.create.infrastructure.config.AllConfigs;
import com.simibubi.create.content.redstone.link.LinkBehaviour;
import com.simibubi.create.content.redstone.link.RedstoneLinkBlock;
import com.simibubi.create.content.redstone.link.RedstoneLinkBlockEntity;
import dev.ryanhcode.sable.sublevel.ClientSubLevel;
import dev.ryanhcode.sable.sublevel.plot.ClientLevelPlot;
import net.minecraft.ChatFormatting;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.Component;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.chunk.LevelChunk;
import net.minecraft.world.level.chunk.status.ChunkStatus;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.HitResult;
import net.minecraft.world.phys.Vec3;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.neoforge.client.event.ClientTickEvent;
import net.neoforged.neoforge.client.event.RegisterKeyMappingsEvent;
import net.neoforged.neoforge.common.NeoForge;
import org.lwjgl.glfw.GLFW;

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

/**
 * Client-side scan state and key handling.
 *
 * <p>The scan iterates loaded block-entity chunks instead of every block in a cube. This makes it
 * practical to cover the full server simulation distance, including links on Sable/Aeronautics
 * sub-levels.</p>
 *
 * <p>The frequency key is read reflectively because Create's {@code Couple} type lives in a
 * separate Catnip artifact. We only need equality, so avoiding a compile-time Catnip dependency
 * keeps this addon small and resilient to Create patch releases.</p>
 */
public final class LinkOverlayClient {
    public static final String MODID = LinkOverlayMod.MODID;

    public static final KeyMapping SCAN_KEY = new KeyMapping(
            "key.create_debuger.scan",
            InputConstants.Type.KEYSYM,
            GLFW.GLFW_KEY_EQUAL,
            "key.categories.create_debuger");

    private static List<LinkRef> highlights = List.of();
    private static LinkRef target;
    private static Vec3 targetHint;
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
            clear();
            return;
        }
        StressOverlay.tick();
        while (SCAN_KEY.consumeClick()) {
            handleDebugKey(mc);
        }
    }

    private static void handleDebugKey(Minecraft mc) {
        if (!(mc.hitResult instanceof BlockHitResult hit) || hit.getType() != HitResult.Type.BLOCK) {
            // The same key is the cancel gesture when no terminal is targeted.
            clear();
            StressOverlay.clear();
            return;
        }

        BlockPos pos = hit.getBlockPos();
        BlockEntity entity = mc.level.getBlockEntity(pos);

        // A stressometer is the explicit cancel target for the stress overlay.
        if (entity instanceof StressGaugeBlockEntity) {
            if (StressOverlay.active()) {
                StressOverlay.clear();
                return;
            }
        }

        if (isSignalTarget(mc, pos)) {
            StressOverlay.clear();
            scan(mc);
            return;
        }

        if (entity instanceof KineticBlockEntity kinetic) {
            clear();
            if (StressOverlay.begin(kinetic)) {
                message(mc, "message.create_debuger.stress_found", ChatFormatting.AQUA);
            } else {
                message(mc, "message.create_debuger.stress_none", ChatFormatting.GRAY);
            }
            return;
        }

        // No debug target under the crosshair: the key cancels any active overlay.
        clear();
        StressOverlay.clear();
    }

    public static boolean isSignalTarget(Minecraft mc, BlockPos pos) {
        float partial = mc.getTimer().getGameTimeDeltaPartialTick(false);
        return resolveTarget(mc, pos, partial) != null;
    }

    private static void scan(Minecraft mc) {
        clear();

        if (!(mc.hitResult instanceof BlockHitResult hit) || hit.getType() != HitResult.Type.BLOCK) {
            message(mc, "message.create_debuger.no_target", ChatFormatting.YELLOW);
            return;
        }

        float partial = mc.getTimer().getGameTimeDeltaPartialTick(false);
        LinkRef selected = resolveTarget(mc, hit.getBlockPos(), partial);
        if (selected == null) {
            message(mc, "message.create_debuger.no_target", ChatFormatting.YELLOW);
            return;
        }

        Object targetChannel = channelOf(mc, selected);
        if (targetChannel == null) {
            message(mc, "message.create_debuger.no_channel", ChatFormatting.YELLOW);
            return;
        }

        Vec3 targetWorld = worldCenter(selected, partial);
        // Sable's BlockGetterMixin returns the sub-level raycast in plot-local coordinates.
        // Only the main-world hit result is usable as a world-space hint.
        targetHint = selected.subLevel() == null ? Vec3.atCenterOf(hit.getBlockPos()) : null;
        Vec3 playerWorld = mc.player.position();
        int simulationBlocks = simulationBlocks(mc);
        int linkRange = AllConfigs.server().logistics.linkRange.get();
        Set<LinkRef> found = new LinkedHashSet<>();
        // The aimed terminal is guaranteed to be in its own network; add it even if a sub-level
        // chunk lookup fails on this frame.
        found.add(selected);

        // The main level.
        scanLevel(mc.level, null, selected, targetChannel, playerWorld, targetWorld,
                simulationBlocks, linkRange, partial, found);

        // Every loaded Sable sub-level (Create Aeronautics moving structures).
        for (ClientSubLevel subLevel : SableCompat.subLevels(mc.level)) {
            scanLevel(subLevel.getLevel(), subLevel, selected, targetChannel,
                    playerWorld, targetWorld, simulationBlocks, linkRange, partial, found);
        }

        if (found.isEmpty()) {
            message(mc, "message.create_debuger.none", ChatFormatting.GRAY);
            return;
        }

        target = selected;
        highlights = List.copyOf(found);
        mc.player.displayClientMessage(
                Component.translatable("message.create_debuger.found", highlights.size())
                        .withStyle(ChatFormatting.AQUA),
                true);
    }

    /**
     * Locate a Redstone Link under the crosshair. Sable renders sub-level blocks in the main world,
     * so a hit position can be either a main-level block position or a world position that has to
     * be inverse-transformed into a sub-level's local space.
     */
    private static LinkRef resolveTarget(Minecraft mc, BlockPos hitPos, float partial) {
        BlockState mainState = mc.level.getBlockState(hitPos);
        BlockEntity mainEntity = mc.level.getBlockEntity(hitPos);
        if (mainState.getBlock() instanceof RedstoneLinkBlock
                && mainEntity instanceof RedstoneLinkBlockEntity) {
            ClientSubLevel owner = SableCompat.subLevelOf(mainEntity);
            return new LinkRef(hitPos, mainState.getValue(RedstoneLinkBlock.RECEIVER),
                    owner, hasSignal(mc.level, hitPos, mainState));
        }

        if (!SableCompat.isLoaded()) {
            return null;
        }

        for (ClientSubLevel subLevel : SableCompat.subLevels(mc.level)) {
            ClientLevel subLevelWorld = subLevel.getLevel();

            // Some Sable hit results already carry a local block position.
            BlockState localState = subLevelWorld.getBlockState(hitPos);
            BlockEntity localEntity = subLevelWorld.getBlockEntity(hitPos);
            if (localState.getBlock() instanceof RedstoneLinkBlock
                    && localEntity instanceof RedstoneLinkBlockEntity) {
                return new LinkRef(hitPos, localState.getValue(RedstoneLinkBlock.RECEIVER),
                        subLevel, hasSignal(subLevelWorld, hitPos, localState));
            }

            // The common case: a world-space block position.
            BlockPos localPos = SableCompat.inverseLocal(subLevel, Vec3.atCenterOf(hitPos), partial);
            BlockState state = subLevelWorld.getBlockState(localPos);
            BlockEntity entity = subLevelWorld.getBlockEntity(localPos);
            if (state.getBlock() instanceof RedstoneLinkBlock
                    && entity instanceof RedstoneLinkBlockEntity) {
                return new LinkRef(localPos, state.getValue(RedstoneLinkBlock.RECEIVER),
                        subLevel, hasSignal(subLevelWorld, localPos, state));
            }
        }
        return null;
    }

    private static void scanLevel(ClientLevel level, ClientSubLevel subLevel, LinkRef selected,
                                  Object targetChannel, Vec3 playerWorld, Vec3 targetWorld,
                                  int simulationBlocks, int linkRange, float partial,
                                  Set<LinkRef> found) {
        int maxPlayerDistanceSq = simulationBlocks * simulationBlocks;
        int maxLinkDistanceSq = linkRange * linkRange;

        List<ChunkPos> chunks = new ArrayList<>();
        if (subLevel == null) {
            BlockPos localCenter = BlockPos.containing(playerWorld);
            int chunkRadius = Math.max(1, (simulationBlocks + 15) >> 4);
            int centerChunkX = localCenter.getX() >> 4;
            int centerChunkZ = localCenter.getZ() >> 4;
            for (int chunkX = centerChunkX - chunkRadius; chunkX <= centerChunkX + chunkRadius; chunkX++) {
                for (int chunkZ = centerChunkZ - chunkRadius; chunkZ <= centerChunkZ + chunkRadius; chunkZ++) {
                    if (level.hasChunk(chunkX, chunkZ)) {
                        chunks.add(new ChunkPos(chunkX, chunkZ));
                    }
                }
            }
        } else {
            // Sable plots are small. Iterate the whole loaded plot rather than trying to invert
            // the moving player position into the sub-level coordinate system.
            ClientLevelPlot plot = subLevel.getPlot();
            ChunkPos min = plot.getChunkMin();
            ChunkPos max = plot.getChunkMax();
            for (int chunkX = min.x; chunkX <= max.x; chunkX++) {
                for (int chunkZ = min.z; chunkZ <= max.z; chunkZ++) {
                    if (level.hasChunk(chunkX, chunkZ)) {
                        chunks.add(new ChunkPos(chunkX, chunkZ));
                    }
                }
            }
        }

        for (ChunkPos chunkPos : chunks) {
            LevelChunk chunk = level.getChunkSource()
                    .getChunk(chunkPos.x, chunkPos.z, ChunkStatus.FULL, false);
            if (chunk == null) {
                continue;
            }
            for (BlockEntity entity : chunk.getBlockEntities().values()) {
                if (!(entity instanceof RedstoneLinkBlockEntity link)) {
                    continue;
                }
                BlockPos pos = entity.getBlockPos();
                BlockState state = level.getBlockState(pos);
                if (!(state.getBlock() instanceof RedstoneLinkBlock)) {
                    continue;
                }
                Vec3 world = subLevel == null
                        ? Vec3.atCenterOf(pos)
                        : SableCompat.worldCenter(subLevel, pos, partial);
                if (world.distanceToSqr(playerWorld) > maxPlayerDistanceSq) {
                    continue;
                }
                // A line requires both terminals to be mutually within Create's link range.
                if (world.distanceToSqr(targetWorld) > maxLinkDistanceSq) {
                    continue;
                }
                Object channel = channelOf(link);
                if (!Objects.equals(targetChannel, channel)) {
                    continue;
                }
                found.add(new LinkRef(pos, state.getValue(RedstoneLinkBlock.RECEIVER),
                        subLevel, hasSignal(level, pos, state)));
            }
        }
    }

    private static int simulationBlocks(Minecraft mc) {
        if (mc.level == null) {
            return 32;
        }
        int chunks = mc.level.getServerSimulationDistance();
        if (chunks <= 0) {
            chunks = mc.options.simulationDistance().get();
        }
        return Math.max(32, chunks * 16);
    }

    private static boolean hasSignal(ClientLevel level, BlockPos pos, BlockState state) {
        if (state.getValue(RedstoneLinkBlock.RECEIVER)) {
            // Prefer the same receivedSignal value that Create's receiver tick uses. The block
            // state POWERED flag can lag behind a Linked Controller remote update.
            BlockEntity be = level.getBlockEntity(pos);
            if (be instanceof RedstoneLinkBlockEntity link && link.getReceivedSignal() > 0) {
                return true;
            }
            return state.hasProperty(RedstoneLinkBlock.POWERED)
                    && state.getValue(RedstoneLinkBlock.POWERED);
        }
        // A transmitter is powered by adjacent redstone; it has no POWERED state of its own.
        return level.getBestNeighborSignal(pos) > 0;
    }

    private static Object channelOf(Minecraft mc, LinkRef ref) {
        ClientLevel level = ref.subLevel() == null ? mc.level : ref.subLevel().getLevel();
        BlockEntity entity = level.getBlockEntity(ref.pos());
        if (!(entity instanceof RedstoneLinkBlockEntity link)) {
            return null;
        }
        return channelOf(link);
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

    public static Vec3 worldCenter(LinkRef ref, float partial) {
        if (ref.subLevel() == null) {
            return Vec3.atCenterOf(ref.pos());
        }
        return SableCompat.worldCenter(ref.subLevel(), ref.pos(), partial);
    }

    private static void clear() {
        highlights = List.of();
        target = null;
        targetHint = null;
    }

    private static void message(Minecraft mc, String key, ChatFormatting color) {
        if (mc.player != null) {
            mc.player.displayClientMessage(Component.translatable(key).withStyle(color), true);
        }
    }

    public static List<LinkRef> highlights() {
        if (highlights.isEmpty()) {
            return highlights;
        }

        // The frequency list is cached at scan time; only the redstone state is refreshed here so
        // the border can react to a lever/button changing while the overlay is open.
        List<LinkRef> updated = null;
        for (int i = 0; i < highlights.size(); i++) {
            LinkRef ref = highlights.get(i);
            ClientLevel level = ref.subLevel() == null
                    ? Minecraft.getInstance().level
                    : ref.subLevel().getLevel();
            if (level == null) {
                continue;
            }
            BlockState state = level.getBlockState(ref.pos());
            if (!(state.getBlock() instanceof RedstoneLinkBlock)) {
                continue;
            }
            boolean signal = hasSignal(level, ref.pos(), state);
            if (signal != ref.signalActive()) {
                if (updated == null) {
                    updated = new ArrayList<>(highlights);
                }
                updated.set(i, new LinkRef(ref.pos(), ref.receiver(), ref.subLevel(), signal));
            }
        }
        if (updated != null) {
            highlights = List.copyOf(updated);
            if (target != null) {
                for (LinkRef ref : highlights) {
                    if (ref.pos().equals(target.pos()) && Objects.equals(ref.subLevel(), target.subLevel())) {
                        target = ref;
                        break;
                    }
                }
            }
        }
        return highlights;
    }

    public static LinkRef target() {
        highlights();
        return target;
    }

    public static Vec3 targetHint() {
        return targetHint;
    }

    public record LinkRef(BlockPos pos, boolean receiver, ClientSubLevel subLevel, boolean signalActive) {
    }
}
