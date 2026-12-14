package dev.mcp.linkoverlay;

import com.simibubi.create.Create;
import com.simibubi.create.api.stress.BlockStressValues;
import com.simibubi.create.content.kinetics.KineticNetwork;
import com.simibubi.create.content.kinetics.base.GeneratingKineticBlockEntity;
import com.simibubi.create.content.kinetics.base.KineticBlockEntity;
import com.simibubi.create.content.kinetics.chainDrive.ChainDriveBlock;
import com.simibubi.create.content.kinetics.transmission.ClutchBlockEntity;
import com.simibubi.create.content.kinetics.transmission.GearshiftBlock;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.phys.Vec3;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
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
    public static final int PROVIDER_COLOR = 0x3399FF;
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
    private static List<Vec3> providerDots = List.of();
    private static List<Vec3> consumerDots = List.of();
    private static List<Vec3> chainDots = List.of();

    private StressOverlay() {
    }

    public static boolean begin(KineticBlockEntity selected) {
        clear();
        if (!(selected.getLevel() instanceof ClientLevel clientLevel)) {
            return false;
        }
        level = clientLevel;
        selectedPos = selected.getBlockPos();
        network = Create.TORQUE_PROPAGATOR.getOrCreateNetworkFor(selected);
        if (network == null) {
            return false;
        }
        active = true;

        addNode(selected, null);
        enqueueNeighbors(selected);
        // The native KineticNetwork map is authoritative for this network. It also exposes remote
        // members (chain endpoints, large boiler shafts) that are not directly adjacent to the
        // selected block. Clutch/disconnected networks have different native network objects.
        if (network != null) {
            for (Map.Entry<KineticBlockEntity, Float> entry : network.members.entrySet()) {
                if (entry.getKey() != null) {
                    addNode(entry.getKey(), entry.getValue());
                    enqueueNeighbors(entry.getKey());
                }
            }
            for (KineticBlockEntity source : network.sources.keySet()) {
                if (source != null) {
                    addNode(source, network.members.get(source));
                    enqueueNeighbors(source);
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
            if (!belongsToSelectedNetwork(member)) {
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

    private static boolean belongsToSelectedNetwork(KineticBlockEntity member) {
        if (network == null) {
            return false;
        }
        KineticNetwork candidate = Create.TORQUE_PROPAGATOR.getOrCreateNetworkFor(member);
        if (candidate == null) {
            return false;
        }
        return candidate == network
                || (candidate.id != null && network.id != null && candidate.id.equals(network.id));
    }

    private static boolean isConnected(KineticBlockEntity from, KineticBlockEntity to) {
        if (from == to) {
            return false;
        }

        // A powered clutch isolates both directions of its shaft.
        if (clutchDisengaged(from) || clutchDisengaged(to)) {
            return false;
        }

        // Clutches physically join two networks but isolate them while powered. Ask the clutch
        // itself whether rotation can pass in this direction instead of relying on network ids.
        Direction direction = Direction.getNearest(
                to.getBlockPos().getX() - from.getBlockPos().getX(),
                to.getBlockPos().getY() - from.getBlockPos().getY(),
                to.getBlockPos().getZ() - from.getBlockPos().getZ());
        if (from instanceof ClutchBlockEntity clutch
                && clutch.getRotationSpeedModifier(direction) == 0.0F) {
            return false;
        }
        if (to instanceof ClutchBlockEntity clutch
                && clutch.getRotationSpeedModifier(direction.getOpposite()) == 0.0F) {
            return false;
        }

        // The candidate's native KineticNetwork is checked separately in tick(). Do not add
        // block-specific belt/controller heuristics here: two belt parts of the same native
        // network must stay connected even when their block-level controllers differ.
        return true;
    }

    private static boolean isProvider(KineticBlockEntity member) {
        return member instanceof GeneratingKineticBlockEntity
                || BlockStressValues.getCapacity(member.getBlockState().getBlock()) > 0.0;
    }

    private static boolean clutchDisengaged(KineticBlockEntity member) {
        return member instanceof ClutchBlockEntity
                && member.getBlockState().getValue(GearshiftBlock.POWERED);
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
        discoveredEdges.putIfAbsent(key, new Edge(from, to, edgeSpeed(from, to)));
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
            if (network != null && network.sources.containsKey(member)) {
                // Exact Create calculation: stored capacity * |generatedSpeed|.
                provided = network.getActualCapacityOf(member);
            } else {
                provided = member.calculateAddedStressCapacity()
                        * Math.abs(member.getGeneratedSpeed());
            }
        }
        float consumed;
        if (network != null && network.members.containsKey(member)) {
            // Exact Create calculation: stored stress * |theoreticalSpeed|.
            consumed = network.getActualStressOf(member);
        } else {
            consumed = member.calculateStressApplied()
                    * Math.abs(member.getTheoreticalSpeed());
        }
        nodes.put(pos, new Node(pos, provider, provided, Math.max(0.0F, consumed),
                isLoadLike(member), isCog(member),
                member.getBlockState().getBlock() instanceof ChainDriveBlock,
                Math.abs(member.getSpeed())));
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
        List<Endpoint> rawProviders = new ArrayList<>();
        List<Endpoint> rawConsumers = new ArrayList<>();
        List<Vec3> providerCenters = new ArrayList<>();
        List<Vec3> consumerCenters = new ArrayList<>();
        for (Node node : nodes.values()) {
            Vec3 center = Vec3.atCenterOf(node.pos);
            if (node.provider) {
                providerCenters.add(center);
                rawProviders.add(new Endpoint(center, "+" + Math.round(node.value) + " SU",
                        PROVIDER_COLOR, node.value));
            }
            if (!node.provider && node.loadLike) {
                consumerCenters.add(center);
                rawConsumers.add(new Endpoint(center,
                        "-" + Math.round(node.consumerValue) + " SU", CONSUMER_COLOR,
                        node.consumerValue));
            }
        }
        members = List.copyOf(memberList);
        providers = groupAdjacent(rawProviders, '+');
        consumers = groupAdjacent(rawConsumers, '-');
        providerDots = List.copyOf(providerCenters);
        consumerDots = List.copyOf(consumerCenters);

        List<Edge> edgeList = new ArrayList<>();
        Set<EdgeKey> edgeKeys = new HashSet<>();
        List<Vec3> chainCenters = new ArrayList<>();
        for (Edge edge : discoveredEdges.values()) {
            Node from = nodes.get(edge.from());
            Node to = nodes.get(edge.to());
            if (from != null && to != null && (from.chain || to.chain)) {
                continue;
            }
            addEdge(edgeKeys, edgeList, edge.from(), edge.to());
        }
        addChainEdges(edgeKeys, edgeList, chainCenters);
        edges = List.copyOf(edgeList);
        chainDots = List.copyOf(chainCenters);
    }

    /**
     * A Create chain drive alternates START / MIDDLE / END blocks. Draw one line between the two
     * physical endpoints instead of one segment per chain block.
     */
    private static void addChainEdges(Set<EdgeKey> keys, List<Edge> edgeList,
                                      List<Vec3> chainCenters) {
        Set<BlockPos> visited = new HashSet<>();
        boolean added = false;
        for (Node node : nodes.values()) {
            if (!node.chain || visited.contains(node.pos)) {
                continue;
            }
            List<BlockPos> component = new ArrayList<>();
            ArrayDeque<BlockPos> queue = new ArrayDeque<>();
            queue.add(node.pos);
            visited.add(node.pos);
            List<BlockPos> boundaries = new ArrayList<>();
            while (!queue.isEmpty()) {
                BlockPos current = queue.poll();
                component.add(current);
                for (Direction direction : Direction.values()) {
                    BlockPos neighbor = current.relative(direction);
                    Node other = nodes.get(neighbor);
                    if (other == null) {
                        continue;
                    }
                    if (other.chain) {
                        if (visited.add(neighbor)) {
                            queue.add(neighbor);
                        }
                    } else if (!boundaries.contains(neighbor)) {
                        boundaries.add(neighbor);
                    }
                }
            }
            List<BlockPos> candidates = boundaries.size() >= 2 ? boundaries : component;
            if (candidates.size() < 2) {
                continue;
            }
            BlockPos[] pair = farthestPair(candidates);
            addEdge(keys, edgeList, pair[0], pair[1]);
            chainCenters.add(Vec3.atCenterOf(pair[0]));
            chainCenters.add(Vec3.atCenterOf(pair[1]));
            added = true;
        }

        if (!added) {
            // Chain-drive endpoints can be separate blocks with an air gap between them. Pair the
            // two farthest chain blocks so the transmission is still shown as two points + line.
            List<BlockPos> allChain = new ArrayList<>();
            for (Node node : nodes.values()) {
                if (node.chain) {
                    allChain.add(node.pos);
                }
            }
            if (allChain.size() >= 2) {
                BlockPos[] pair = farthestPair(allChain);
                addEdge(keys, edgeList, pair[0], pair[1]);
                chainCenters.add(Vec3.atCenterOf(pair[0]));
                chainCenters.add(Vec3.atCenterOf(pair[1]));
            }
        }
    }

    private static boolean addEdge(Set<EdgeKey> keys, List<Edge> edges, BlockPos a, BlockPos b) {
        EdgeKey key = a.asLong() <= b.asLong()
                ? new EdgeKey(a, b)
                : new EdgeKey(b, a);
        if (!keys.add(key)) {
            return false;
        }
        edges.add(new Edge(a, b, edgeSpeed(a, b)));
        return true;
    }

    private static float edgeSpeed(BlockPos a, BlockPos b) {
        Node first = nodes.get(a);
        Node second = nodes.get(b);
        if (first == null || second == null) {
            return 0.0F;
        }
        return (first.speed + second.speed) * 0.5F;
    }

    private static BlockPos[] farthestPair(List<BlockPos> positions) {
        BlockPos first = positions.getFirst();
        BlockPos second = positions.get(1);
        double best = -1.0;
        for (int i = 0; i < positions.size(); i++) {
            for (int j = i + 1; j < positions.size(); j++) {
                double distance = positions.get(i).distSqr(positions.get(j));
                if (distance > best) {
                    best = distance;
                    first = positions.get(i);
                    second = positions.get(j);
                }
            }
        }
        return new BlockPos[]{first, second};
    }

    /**
     * Merge same-type nodes whose block positions are in each other's 3x3x3 neighbourhood
     * (including diagonals). The aggregate value is shown at the arithmetic centroid of the
     * grouped block centres. Provider and consumer lists are grouped independently.
     */
    private static List<Endpoint> groupAdjacent(List<Endpoint> raw, char sign) {
        if (raw.isEmpty()) {
            return List.of();
        }
        boolean[] used = new boolean[raw.size()];
        List<Endpoint> result = new ArrayList<>();
        Map<BlockPos, Integer> byBlock = new HashMap<>();
        for (int i = 0; i < raw.size(); i++) {
            byBlock.putIfAbsent(BlockPos.containing(raw.get(i).center()), i);
        }
        for (int i = 0; i < raw.size(); i++) {
            if (used[i]) {
                continue;
            }
            List<Integer> group = new ArrayList<>();
            ArrayDeque<Integer> queue = new ArrayDeque<>();
            used[i] = true;
            queue.add(i);
            while (!queue.isEmpty()) {
                int index = queue.poll();
                group.add(index);
                BlockPos current = BlockPos.containing(raw.get(index).center());
                for (int dx = -1; dx <= 1; dx++) {
                    for (int dy = -1; dy <= 1; dy++) {
                        for (int dz = -1; dz <= 1; dz++) {
                            Integer neighbor = byBlock.get(current.offset(dx, dy, dz));
                            if (neighbor != null && !used[neighbor]) {
                                used[neighbor] = true;
                                queue.add(neighbor);
                            }
                        }
                    }
                }
            }

            Vec3 sum = Vec3.ZERO;
            float amount = 0.0F;
            for (int index : group) {
                Endpoint endpoint = raw.get(index);
                sum = sum.add(endpoint.center());
                amount += endpoint.amount();
            }
            Vec3 centroid = sum.scale(1.0 / group.size());
            result.add(new Endpoint(centroid,
                    sign + "" + Math.round(amount) + " SU",
                    raw.get(group.getFirst()).color(), amount));
        }
        return List.copyOf(result);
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
        providerDots = List.of();
        consumerDots = List.of();
        chainDots = List.of();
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

    public static List<Vec3> providerDots() {
        return providerDots;
    }

    public static List<Vec3> consumerDots() {
        return consumerDots;
    }

    public static List<Vec3> chainDots() {
        return chainDots;
    }

    public record Endpoint(Vec3 center, String text, int color, float amount) {
    }

    public record Edge(BlockPos from, BlockPos to, float speed) {
    }

    private record Frontier(BlockPos pos, BlockPos from) {
    }

    private record Node(BlockPos pos, boolean provider, float value, float consumerValue,
                        boolean loadLike, boolean cog, boolean chain, float speed) {
    }

    private record EdgeKey(BlockPos a, BlockPos b) {
    }
}
