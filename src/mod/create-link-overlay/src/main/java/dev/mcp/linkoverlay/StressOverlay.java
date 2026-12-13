package dev.mcp.linkoverlay;

import com.simibubi.create.api.stress.BlockStressValues;
import com.simibubi.create.content.kinetics.KineticNetwork;
import com.simibubi.create.content.kinetics.base.KineticBlockEntity;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.level.block.entity.BlockEntity;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Incremental stress-network snapshot.
 *
 * <p>Instead of scanning every chunk by network id, the network is discovered by walking the
 * physically adjacent kinetic blocks from the selected shaft. This finds providers and loads even
 * when the client-side network id is missing. Work is time-sliced per client tick.</p>
 */
public final class StressOverlay {
    public static final int PROVIDER_COLOR = 0x00FF00;
    public static final int CONSUMER_COLOR = 0xFFFF00;
    private static final int MAX_MEMBERS = 2048;
    private static final int POSITIONS_PER_TICK = 512;
    private static final long TICK_BUDGET_NANOS = 2_000_000L;

    private static boolean active;
    private static boolean scanning;
    private static ClientLevel level;
    private static KineticNetwork network;
    private static BlockPos selectedPos = BlockPos.ZERO;
    private static final Map<BlockPos, Node> nodes = new LinkedHashMap<>();
    private static final Set<BlockPos> checked = new HashSet<>();
    private static final ArrayDeque<BlockPos> frontier = new ArrayDeque<>();

    private static List<BlockPos> members = List.of();
    private static List<Edge> edges = List.of();
    private static List<Endpoint> providers = List.of();
    private static List<Endpoint> consumers = List.of();

    private StressOverlay() {
    }

    public static boolean begin(KineticBlockEntity selected) {
        clear();
        if (!(selected.getLevel() instanceof ClientLevel clientLevel)) {
            return false;
        }
        level = clientLevel;
        selectedPos = selected.getBlockPos();
        network = selected.getOrCreateNetwork();
        active = true;

        addNode(selected, null);
        enqueueNeighbors(selected);
        if (network != null) {
            for (Map.Entry<KineticBlockEntity, Float> entry : network.members.entrySet()) {
                KineticBlockEntity member = entry.getKey();
                if (member != null) {
                    addNode(member, entry.getValue());
                    enqueueNeighbors(member);
                }
            }
            // Sources can be present even when the member map has not been rebuilt yet.
            for (Map.Entry<KineticBlockEntity, Float> entry : network.sources.entrySet()) {
                KineticBlockEntity member = entry.getKey();
                if (member != null) {
                    addNode(member, network.members.get(member));
                    enqueueNeighbors(member);
                }
            }
        }
        scanning = !frontier.isEmpty();
        refresh();
        return active;
    }

    /** Called once per client tick while a stress network is displayed. */
    public static void tick() {
        if (!active || !scanning || level == null) {
            return;
        }

        long deadline = System.nanoTime() + TICK_BUDGET_NANOS;
        int processed = 0;
        while (!frontier.isEmpty() && processed < POSITIONS_PER_TICK && System.nanoTime() < deadline) {
            BlockPos pos = frontier.poll();
            processed++;
            if (!checked.add(pos) || !level.isLoaded(pos)) {
                continue;
            }
            BlockEntity entity = level.getBlockEntity(pos);
            if (entity instanceof KineticBlockEntity member) {
                addNode(member, network == null ? null : network.members.get(member));
                enqueueNeighbors(member);
            }
            if (nodes.size() >= MAX_MEMBERS) {
                frontier.clear();
                break;
            }
        }
        if (frontier.isEmpty()) {
            scanning = false;
        }
        refresh();
    }

    private static void enqueueNeighbors(KineticBlockEntity member) {
        BlockPos pos = member.getBlockPos();
        for (Direction direction : Direction.values()) {
            frontier.add(pos.relative(direction));
        }
        if (isCog(member)) {
            for (int dx = -1; dx <= 1; dx++) {
                for (int dy = -1; dy <= 1; dy++) {
                    for (int dz = -1; dz <= 1; dz++) {
                        if (dx * dx + dy * dy + dz * dz == 2) {
                            frontier.add(pos.offset(dx, dy, dz));
                        }
                    }
                }
            }
        }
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
                provided = source * Math.abs(member.getGeneratedSpeed());
            } else {
                provided = (float) BlockStressValues.getCapacity(block)
                        * Math.abs(member.getGeneratedSpeed());
            }
        }
        float consumed;
        if (networkStress != null) {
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
            if (!node.provider && node.loadLike) {
                consumerList.add(new Endpoint(node.pos,
                        "-" + Math.round(node.consumerValue) + " SU", CONSUMER_COLOR));
            }
            for (Direction direction : Direction.values()) {
                Node other = nodes.get(node.pos.relative(direction));
                if (other != null) {
                    addEdge(edgeKeys, edgeList, node.pos, other.pos);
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
        network = null;
        selectedPos = BlockPos.ZERO;
        nodes.clear();
        checked.clear();
        frontier.clear();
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
