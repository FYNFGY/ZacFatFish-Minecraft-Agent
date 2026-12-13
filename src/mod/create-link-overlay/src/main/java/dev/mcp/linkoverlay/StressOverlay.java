package dev.mcp.linkoverlay;

import com.simibubi.create.content.kinetics.KineticNetwork;
import com.simibubi.create.content.kinetics.base.KineticBlockEntity;
import com.simibubi.create.api.stress.BlockStressValues;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.chunk.LevelChunk;
import net.minecraft.world.level.chunk.status.ChunkStatus;
import net.minecraft.world.level.ChunkPos;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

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
    private static final int CHUNKS_PER_TICK = 16;
    private static final long TICK_BUDGET_NANOS = 2_000_000L;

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
        Long id = selected.network != null ? selected.network
                : (selectedNetwork == null ? null : selectedNetwork.id);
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
        List<ChunkPos> queuedChunks = new ArrayList<>();
        for (int chunkX = centerChunkX - chunkRadius; chunkX <= centerChunkX + chunkRadius; chunkX++) {
            for (int chunkZ = centerChunkZ - chunkRadius; chunkZ <= centerChunkZ + chunkRadius; chunkZ++) {
                if (clientLevel.hasChunk(chunkX, chunkZ)) {
                    queuedChunks.add(new ChunkPos(chunkX, chunkZ));
                }
            }
        }
        // Load the vicinity first; the network map may already contain distant members, and the
        // local chunks are where the cursor's network is most likely to be.
        queuedChunks.sort(java.util.Comparator.comparingDouble(chunk ->
                chunk.distanceSquared(new ChunkPos(centerChunkX, centerChunkZ))));
        pendingChunks.addAll(queuedChunks);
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
                if (entity instanceof KineticBlockEntity member) {
                    boolean sameNetwork = member.network != null && networkId.equals(member.network);
                    if (!sameNetwork) {
                        // Some load blocks do not have their network id populated on the client.
                        // If they touch a known member they belong to the same physical kinetic
                        // network, so include them in the fallback snapshot.
                        for (net.minecraft.core.Direction direction
                                : net.minecraft.core.Direction.values()) {
                            if (nodes.containsKey(member.getBlockPos().relative(direction))) {
                                sameNetwork = true;
                                break;
                            }
                        }
                    }
                    if (sameNetwork) {
                        addNode(member, network == null ? null : network.members.get(member));
                    }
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
        var block = member.getBlockState().getBlock();
        boolean provider = member.isSource()
                || BlockStressValues.getCapacity(block) > 0.0
                || (network != null && network.sources.containsKey(member));
        float provided = 0.0F;
        if (provider) {
            Float source = network == null ? null : network.sources.get(member);
            if (source != null) {
                // Create's getActualCapacityOf applies the generated-speed multiplier.
                provided = source * Math.abs(member.getGeneratedSpeed());
            } else {
                provided = (float) BlockStressValues.getCapacity(block)
                        * Math.abs(member.getGeneratedSpeed());
            }
        }
        float consumed;
        if (networkStress != null) {
            // Create's getActualStressOf applies the theoretical-speed multiplier.
            consumed = networkStress * Math.abs(member.getTheoreticalSpeed());
        } else {
            consumed = (float) BlockStressValues.getImpact(block)
                    * Math.abs(member.getTheoreticalSpeed());
        }
        nodes.put(pos, new Node(pos, provider, provided, Math.max(0.0F, consumed),
                isLoadLike(member), isCog(member)));
    }

    private static boolean isLoadLike(KineticBlockEntity member) {
        return BlockStressValues.getImpact(member.getBlockState().getBlock()) > 0.0;
    }

    private static boolean isCog(KineticBlockEntity member) {
        return BuiltInRegistries.BLOCK.getKey(member.getBlockState().getBlock())
                .getPath().contains("cogwheel");
    }

    private static void refresh() {
        List<BlockPos> memberList = new ArrayList<>(nodes.keySet());
        List<Endpoint> providerList = new ArrayList<>();
        List<Endpoint> consumerList = new ArrayList<>();
        List<Edge> edgeList = new ArrayList<>();
        Set<EdgeKey> edgeKeys = new HashSet<>();

        for (Node node : nodes.values()) {
            if (node.provider) {
                providerList.add(new Endpoint(node.pos, "+" + Math.round(node.value) + " SU",
                        PROVIDER_COLOR));
            }
            // Show load endpoints even if Create has not populated their stress map yet. This is
            // essential when a network is overstressed; the endpoint must not silently disappear.
            if (!node.provider && (node.loadLike || node.consumerValue > 0.0F)) {
                consumerList.add(new Endpoint(node.pos,
                        "-" + Math.round(node.consumerValue) + " SU", CONSUMER_COLOR));
            }

            for (net.minecraft.core.Direction direction : net.minecraft.core.Direction.values()) {
                Node other = nodes.get(node.pos.relative(direction));
                if (other != null && addEdge(edgeKeys, edgeList, node.pos, other.pos)) {
                    // edge added
                }
            }
            if (node.cog) {
                for (int dx = -1; dx <= 1; dx++) {
                    for (int dy = -1; dy <= 1; dy++) {
                        for (int dz = -1; dz <= 1; dz++) {
                            if (dx * dx + dy * dy + dz * dz != 2) {
                                continue;
                            }
                            Node other = nodes.get(node.pos.offset(dx, dy, dz));
                            if (other != null && other.cog) {
                                addEdge(edgeKeys, edgeList, node.pos, other.pos);
                            }
                        }
                    }
                }
            }
        }
        members = List.copyOf(memberList);
        providers = List.copyOf(providerList);
        consumers = List.copyOf(consumerList);
        edges = List.copyOf(edgeList);
    }

    private static boolean addEdge(Set<EdgeKey> keys, List<Edge> edges, BlockPos a, BlockPos b) {
        EdgeKey key = a.asLong() <= b.asLong()
                ? new EdgeKey(a, b)
                : new EdgeKey(b, a);
        if (!keys.add(key)) {
            return false;
        }
        edges.add(new Edge(a, b));
        return true;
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

    private record Node(BlockPos pos, boolean provider, float value, float consumerValue,
                        boolean loadLike, boolean cog) {
    }

    private record EdgeKey(BlockPos a, BlockPos b) {
    }
}
