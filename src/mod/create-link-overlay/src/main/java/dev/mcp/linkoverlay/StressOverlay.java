package dev.mcp.linkoverlay;

import com.simibubi.create.content.kinetics.KineticNetwork;
import com.simibubi.create.content.kinetics.base.KineticBlockEntity;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.chunk.LevelChunk;
import net.minecraft.world.level.chunk.status.ChunkStatus;
import net.minecraft.world.level.ChunkPos;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Incremental snapshot of a Create kinetic/stress network.
 *
 * <p>The initial network map is used immediately. Additional loaded chunks are scanned 8 at a time
 * with a 1.5 ms tick budget, so pressing the key never blocks the client on a large network.</p>
 *
 * <p>Blue lines show the network tree; consumers have yellow dots and red {@code -SU} labels,
 * providers have green dots and green {@code +SU} labels.</p>
 */
public final class StressOverlay {
    public static final int PROVIDER_COLOR = 0x55FF55;
    public static final int CONSUMER_COLOR = 0xFF5555;
    private static final int MAX_MEMBERS = 1024;
    private static final int CHUNKS_PER_TICK = 8;
    private static final long TICK_BUDGET_NANOS = 1_500_000L;

    private static boolean active;
    private static boolean scanning;
    private static ClientLevel level;
    private static Long networkId;
    private static KineticNetwork network;
    private static BlockPos selectedPos = BlockPos.ZERO;
    private static final Map<BlockPos, Node> nodes = new LinkedHashMap<>();
    private static final ArrayDeque<ChunkPos> pendingChunks = new ArrayDeque<>();

    private static List<BlockPos> members = List.of();
    private static List<Edge> edges = List.of();
    private static List<Endpoint> providers = List.of();
    private static List<Endpoint> consumers = List.of();

    private StressOverlay() {
    }

    /**
     * Starts displaying a stress network. This method is intentionally cheap: it only consumes the
     * already-synced network map and queues the fallback chunk scan.
     */
    public static boolean begin(KineticBlockEntity selected) {
        clear();

        if (!(selected.getLevel() instanceof ClientLevel clientLevel)) {
            return false;
        }
        KineticNetwork selectedNetwork = selected.getOrCreateNetwork();
        Long id = selected.network;
        if (selectedNetwork == null || id == null) {
            return false;
        }

        level = clientLevel;
        networkId = id;
        network = selectedNetwork;
        selectedPos = selected.getBlockPos();
        active = true;

        // Fast path: all members already known by the client network.
        addNode(selected, selectedNetwork.members.get(selected));
        for (Map.Entry<KineticBlockEntity, Float> entry : selectedNetwork.members.entrySet()) {
            addNode(entry.getKey(), entry.getValue());
        }
        addNode(selected, selectedNetwork.members.get(selected));

        // Slow path: fill in members missing from the client map, a few chunks per tick.
        int simulationBlocks = Math.max(32, clientLevel.getServerSimulationDistance() * 16);
        int chunkRadius = Math.max(1, (simulationBlocks + 15) >> 4);
        int centerChunkX = selectedPos.getX() >> 4;
        int centerChunkZ = selectedPos.getZ() >> 4;
        for (int chunkX = centerChunkX - chunkRadius; chunkX <= centerChunkX + chunkRadius; chunkX++) {
            for (int chunkZ = centerChunkZ - chunkRadius; chunkZ <= centerChunkZ + chunkRadius; chunkZ++) {
                if (clientLevel.hasChunk(chunkX, chunkZ)) {
                    pendingChunks.add(new ChunkPos(chunkX, chunkZ));
                }
            }
        }
        scanning = !pendingChunks.isEmpty();
        refresh();
        return active;
    }

    /** Called once per client tick while a stress network is displayed. */
    public static void tick() {
        if (!active || !scanning || level == null || networkId == null) {
            return;
        }

        long deadline = System.nanoTime() + TICK_BUDGET_NANOS;
        int processed = 0;
        while (!pendingChunks.isEmpty() && processed < CHUNKS_PER_TICK && System.nanoTime() < deadline) {
            ChunkPos chunkPos = pendingChunks.poll();
            LevelChunk chunk = level.getChunkSource()
                    .getChunk(chunkPos.x, chunkPos.z, ChunkStatus.FULL, false);
            processed++;
            if (chunk == null) {
                continue;
            }
            for (BlockEntity entity : chunk.getBlockEntities().values()) {
                if (entity instanceof KineticBlockEntity member && member.network != null
                        && networkId.equals(member.network)) {
                    addNode(member, network == null ? null : network.members.get(member));
                }
                if (nodes.size() >= MAX_MEMBERS) {
                    pendingChunks.clear();
                    break;
                }
            }
        }

        if (pendingChunks.isEmpty()) {
            scanning = false;
        }
        refresh();
    }

    private static void addNode(KineticBlockEntity member, Float networkStress) {
        if (member == null || nodes.size() >= MAX_MEMBERS) {
            return;
        }
        BlockPos pos = member.getBlockPos();
        if (nodes.containsKey(pos)) {
            return;
        }
        boolean provider = member.isSource()
                || (network != null && network.sources.containsKey(member));
        float provided = 0.0F;
        if (provider) {
            Float source = network == null ? null : network.sources.get(member);
            if (source != null) {
                // Create's getActualCapacityOf applies the generated-speed multiplier.
                provided = source * Math.abs(member.getGeneratedSpeed());
            } else {
                provided = member.calculateAddedStressCapacity();
            }
        }
        float consumed;
        if (networkStress != null) {
            // Create's getActualStressOf applies the theoretical-speed multiplier.
            consumed = networkStress * Math.abs(member.getTheoreticalSpeed());
        } else {
            consumed = member.calculateStressApplied();
        }
        nodes.put(pos, new Node(pos, provider, provided, Math.max(0.0F, consumed)));
    }

    private static void refresh() {
        List<BlockPos> memberList = new ArrayList<>(nodes.keySet());
        List<Endpoint> providerList = new ArrayList<>();
        List<Endpoint> consumerList = new ArrayList<>();
        List<Edge> edgeList = new ArrayList<>();
        BlockPos root = nodes.containsKey(selectedPos) ? selectedPos : memberList.getFirst();

        for (Node node : nodes.values()) {
            if (!node.pos.equals(root)) {
                edgeList.add(new Edge(root, node.pos));
            }
            if (node.provider) {
                providerList.add(new Endpoint(node.pos, "+" + Math.round(node.value) + " SU",
                        PROVIDER_COLOR));
            }
            if (node.consumerValue > 0.0F) {
                consumerList.add(new Endpoint(node.pos, "-" + Math.round(node.consumerValue) + " SU",
                        CONSUMER_COLOR));
            }
        }
        members = List.copyOf(memberList);
        providers = List.copyOf(providerList);
        consumers = List.copyOf(consumerList);
        edges = List.copyOf(edgeList);
    }

    public static void clear() {
        active = false;
        scanning = false;
        level = null;
        networkId = null;
        network = null;
        selectedPos = BlockPos.ZERO;
        nodes.clear();
        pendingChunks.clear();
        members = List.of();
        edges = List.of();
        providers = List.of();
        consumers = List.of();
    }

    public static boolean active() {
        return active;
    }

    public static boolean scanning() {
        return scanning;
    }

    public static BlockPos selectedPos() {
        return selectedPos;
    }

    public static List<BlockPos> members() {
        return members;
    }

    public static List<Edge> edges() {
        return edges;
    }

    public static List<Endpoint> providers() {
        return providers;
    }

    public static List<Endpoint> consumers() {
        return consumers;
    }

    public record Endpoint(BlockPos pos, String text, int color) {
    }

    public record Edge(BlockPos from, BlockPos to) {
    }

    private record Node(BlockPos pos, boolean provider, float value, float consumerValue) {
    }
}
