package dev.mcp.linkoverlay;

import com.simibubi.create.content.kinetics.KineticNetwork;
import com.simibubi.create.content.kinetics.base.KineticBlockEntity;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.chunk.LevelChunk;
import net.minecraft.world.level.chunk.status.ChunkStatus;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Snapshot of one Create kinetic/stress network.
 *
 * <p>The network is rendered as a blue connection tree. Consumers get a yellow dot and a red
 * {@code -SU} label; providers get a green dot and a green {@code +SU} label. Values are taken from
 * the network's actual stress/capacity maps first, so overstressed networks still report both
 * sides instead of silently dropping the load.</p>
 */
public final class StressOverlay {
    public static final int PROVIDER_COLOR = 0x55FF55;
    public static final int CONSUMER_COLOR = 0xFF5555;
    private static final int MAX_MEMBERS = 1024;

    private static boolean active;
    private static BlockPos selectedPos = BlockPos.ZERO;
    private static List<BlockPos> members = List.of();
    private static List<Edge> edges = List.of();
    private static List<Endpoint> providers = List.of();
    private static List<Endpoint> consumers = List.of();

    private StressOverlay() {
    }

    public static boolean show(KineticBlockEntity selected) {
        KineticNetwork network = selected.getOrCreateNetwork();
        Long networkId = selected.network;
        if (network == null || networkId == null
                || !(selected.getLevel() instanceof net.minecraft.client.multiplayer.ClientLevel level)) {
            return false;
        }

        Map<BlockPos, Node> byPos = new LinkedHashMap<>();

        // The network maps are the authoritative source when the client has a populated network.
        for (Map.Entry<KineticBlockEntity, Float> entry : network.members.entrySet()) {
            addNode(byPos, entry.getKey(), entry.getValue(), network);
        }
        addNode(byPos, selected, network.members.get(selected), network);

        // Fallback for clients where the network map is partial: find all loaded blocks that carry
        // the same network id. This also keeps the overlay useful when a network is overstressed
        // and Create has not rebuilt the full map yet.
        int simulationBlocks = Math.max(32, level.getServerSimulationDistance() * 16);
        int chunkRadius = Math.max(1, (simulationBlocks + 15) >> 4);
        int centerChunkX = selected.getBlockPos().getX() >> 4;
        int centerChunkZ = selected.getBlockPos().getZ() >> 4;
        for (int chunkX = centerChunkX - chunkRadius; chunkX <= centerChunkX + chunkRadius; chunkX++) {
            for (int chunkZ = centerChunkZ - chunkRadius; chunkZ <= centerChunkZ + chunkRadius; chunkZ++) {
                if (!level.hasChunk(chunkX, chunkZ)) {
                    continue;
                }
                LevelChunk chunk = level.getChunkSource()
                        .getChunk(chunkX, chunkZ, ChunkStatus.FULL, false);
                if (chunk == null) {
                    continue;
                }
                for (BlockEntity entity : chunk.getBlockEntities().values()) {
                    if (entity instanceof KineticBlockEntity member && member.network != null
                            && networkId.equals(member.network)) {
                        addNode(byPos, member, network.members.get(member), network);
                    }
                    if (byPos.size() >= MAX_MEMBERS) {
                        break;
                    }
                }
            }
        }

        if (byPos.size() <= 1) {
            return false;
        }

        selectedPos = selected.getBlockPos();
        members = List.copyOf(byPos.keySet());

        List<Endpoint> providerList = new ArrayList<>();
        List<Endpoint> consumerList = new ArrayList<>();
        for (Node node : byPos.values()) {
            if (node.provider) {
                providerList.add(new Endpoint(node.pos, "+" + Math.round(node.value) + " SU",
                        PROVIDER_COLOR));
            }
            if (node.consumerValue > 0.0F) {
                consumerList.add(new Endpoint(node.pos, "-" + Math.round(node.consumerValue) + " SU",
                        CONSUMER_COLOR));
            }
        }
        providers = List.copyOf(providerList);
        consumers = List.copyOf(consumerList);

        // A compact connection tree (Prim from the selected shaft) shows the network shape without
        // drawing a full block for every shaft.
        edges = buildTree(members, selectedPos);
        active = members.size() > 1;
        return active;
    }

    private static void addNode(Map<BlockPos, Node> byPos, KineticBlockEntity member,
                                Float networkStress, KineticNetwork network) {
        BlockPos pos = member.getBlockPos();
        if (byPos.containsKey(pos)) {
            return;
        }
        boolean provider = member.isSource() || network.sources.containsKey(member);
        float provided = 0.0F;
        if (provider) {
            Float source = network.sources.get(member);
            provided = source == null ? network.getActualCapacityOf(member) : source;
            if (provided <= 0.0F) {
                provided = member.calculateAddedStressCapacity();
            }
        }
        float consumed = networkStress == null ? 0.0F : networkStress;
        if (consumed <= 0.0F) {
            consumed = network.getActualStressOf(member);
        }
        if (consumed <= 0.0F) {
            consumed = member.calculateStressApplied();
        }
        byPos.put(pos, new Node(pos, provider, provided, Math.max(0.0F, consumed)));
    }

    private static List<Edge> buildTree(List<BlockPos> positions, BlockPos start) {
        if (positions.size() < 2) {
            return List.of();
        }
        List<BlockPos> connected = new ArrayList<>();
        BlockPos root = positions.contains(start) ? start : positions.getFirst();
        connected.add(root);
        List<BlockPos> remaining = new ArrayList<>(positions);
        remaining.remove(root);
        List<Edge> result = new ArrayList<>();
        while (!remaining.isEmpty()) {
            BlockPos best = null;
            BlockPos parent = null;
            double bestDistance = Double.MAX_VALUE;
            for (BlockPos candidate : remaining) {
                for (BlockPos attached : connected) {
                    double distance = candidate.distSqr(attached);
                    if (distance < bestDistance) {
                        bestDistance = distance;
                        best = candidate;
                        parent = attached;
                    }
                }
            }
            if (best == null) {
                break;
            }
            result.add(new Edge(parent, best));
            connected.add(best);
            remaining.remove(best);
        }
        return List.copyOf(result);
    }

    public static void clear() {
        active = false;
        selectedPos = BlockPos.ZERO;
        members = List.of();
        edges = List.of();
        providers = List.of();
        consumers = List.of();
    }

    public static boolean active() {
        return active;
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
