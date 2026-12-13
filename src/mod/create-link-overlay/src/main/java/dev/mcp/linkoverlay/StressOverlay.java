package dev.mcp.linkoverlay;

import com.simibubi.create.api.stress.BlockStressValues;
import com.simibubi.create.content.kinetics.KineticNetwork;
import com.simibubi.create.content.kinetics.base.GeneratingKineticBlockEntity;
import com.simibubi.create.content.kinetics.base.KineticBlockEntity;
import com.simibubi.create.content.kinetics.belt.BeltBlockEntity;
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
 * <p>The network is walked from the selected kinetic block through real adjacent connections.
 * Work is time-sliced per client tick. Edges are recorded only when the BFS actually crosses a
 * valid connection; that prevents two adjacent but independent belts (or separate kinetic
 * networks) from being drawn as connected.</p>
 */
public final class StressOverlay {
    public static final int PROVIDER_COLOR = 0x00FF00;
    public static final int CONSUMER_COLOR = 0xFF5555;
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
    private static final ArrayDeque<Frontier> frontier = new ArrayDeque<>();
    private static final Map<EdgeKey, Edge> discoveredEdges = new LinkedHashMap<>();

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
            Frontier step = frontier.poll();
            processed++;
            if (checked.contains(step.pos()) || !level.isLoaded(step.pos())) {
                continue;
            }
            BlockEntity entity = level.getBlockEntity(step.pos());
            if (!(entity instanceof KineticBlockEntity member)) {
                checked.add(step.pos());
                continue;
            }

            BlockEntity parentEntity = level.getBlockEntity(step.from());
            KineticBlockEntity parent = parentEntity instanceof KineticBlockEntity kinetic
                    ? kinetic
                    : null;
            if (parent != null && !isConnected(parent, member)) {
                // Adjacent but different network / separate belt line. Do not mark this position
                // checked: another valid parent may reach it later.
                continue;
            }

            checked.add(step.pos());
            addNode(member, network == null ? null : network.members.get(member));
            if (parent != null) {
                addDiscoveredEdge(step.from(), step.pos());
            }
            enqueueNeighbors(member);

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

    private static boolean isConnected(KineticBlockEntity from, KineticBlockEntity to) {
        if (from == to) {
            return false;
        }
        // Belts are the one common case where two blocks can be face-adjacent but belong to two
        // independent belt lines. A belt part only connects along its own controller chain.
        if (from instanceof BeltBlockEntity first && to instanceof BeltBlockEntity second) {
            BlockPos firstController = first.getController();
            BlockPos secondController = second.getController();
            if (firstController != null && secondController != null) {
                return firstController.equals(secondController);
            }
        }
        return true;
    }

    private static boolean isProvider(KineticBlockEntity member) {
        return member instanceof GeneratingKineticBlockEntity
                || BlockStressValues.getCapacity(member.getBlockState().getBlock()) > 0.0;
    }

    private static void enqueueNeighbors(KineticBlockEntity member) {
        BlockPos pos = member.getBlockPos();
        for (Direction direction : Direction.values()) {
            frontier.add(new Frontier(pos.relative(direction), pos));
        }
        if (isCog(member)) {
            for (int dx = -1; dx <= 1; dx++) {
                for (int dy = -1; dy <= 1; dy++) {
                    for (int dz = -1; dz <= 1; dz++) {
                        if (dx * dx + dy * dy + dz * dz == 2) {
                            frontier.add(new Frontier(pos.offset(dx, dy, dz), pos));
                        }
                    }
                }
            }
        }
    }

    private static void addDiscoveredEdge(BlockPos from, BlockPos to) {
        EdgeKey key = from.asLong() <= to.asLong()
                ? new EdgeKey(from, to)
                : new EdgeKey(to, from);
        discoveredEdges.putIfAbsent(key, new Edge(from, to));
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
        boolean provider = isProvider(member)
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
            if (provided <= 0.0F) {
                provided = member.calculateAddedStressCapacity();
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
        for (Node node : nodes.values()) {
            if (node.provider) {
                providerList.add(new Endpoint(node.pos, "+" + Math.round(node.value) + " SU",
                        PROVIDER_COLOR));
            }
            if (!node.provider && node.loadLike) {
                consumerList.add(new Endpoint(node.pos,
                        "-" + Math.round(node.consumerValue) + " SU", CONSUMER_COLOR));
            }
        }
        members = List.copyOf(memberList);
        providers = List.copyOf(providerList);
        consumers = List.copyOf(consumerList);
        edges = List.copyOf(discoveredEdges.values());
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
        discoveredEdges.clear();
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

    private record Frontier(BlockPos pos, BlockPos from) {
    }

    private record Node(BlockPos pos, boolean provider, float value, float consumerValue,
                        boolean loadLike, boolean cog) {
    }

    private record EdgeKey(BlockPos a, BlockPos b) {
    }
}
