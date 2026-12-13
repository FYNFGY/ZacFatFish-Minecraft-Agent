package dev.mcp.linkoverlay;

import com.simibubi.create.content.kinetics.belt.BeltBlockEntity;
import com.simibubi.create.content.kinetics.fan.EncasedFanBlockEntity;
import com.simibubi.create.content.logistics.chute.ChuteBlockEntity;
import com.simibubi.create.content.logistics.funnel.FunnelBlock;
import com.simibubi.create.content.logistics.funnel.FunnelBlockEntity;
import com.simibubi.create.content.logistics.vault.ItemVaultBlockEntity;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.Vec3i;
import net.minecraft.tags.FluidTags;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.entity.HopperBlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.material.FluidState;
import net.minecraft.world.phys.Vec3;
import net.neoforged.neoforge.capabilities.Capabilities;
import net.neoforged.neoforge.items.IItemHandler;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Breadth-first item-path simulation for chests, item vaults and other capability-backed
 * containers.
 *
 * <p>A real item is not inserted. Every adjacent item handler is treated as a possible downstream
 * destination (filters are assumed to accept the hypothetical item), which keeps the simulation
 * read-only and safe on a client. Branches are explored concurrently; the renderer reveals them
 * over the configured simulation time.</p>
 */
public final class ItemPathOverlay {
    private static final int MAX_NODES = 256;
    private static int simulationSeconds = 30;

    private static boolean active;
    private static BlockPos start = BlockPos.ZERO;
    private static List<Node> nodes = List.of();
    private static List<Edge> edges = List.of();
    private static long startedAt;
    private static int maxDepth;

    private ItemPathOverlay() {
    }

    public static boolean isItemContainer(Level level, BlockPos pos) {
        return handlerAt(level, pos) != null;
    }

    public static boolean show(Level level, BlockPos source) {
        if (handlerAt(level, source) == null) {
            return false;
        }

        Map<BlockPos, Node> found = new LinkedHashMap<>();
        Set<EdgeKey> edgeKeys = new LinkedHashSet<>();
        List<Edge> foundEdges = new ArrayList<>();
        ArrayDeque<Node> queue = new ArrayDeque<>();

        BlockPos rootPos = canonical(level, source);
        Node root = new Node(rootPos, 0);
        found.put(rootPos, root);
        queue.add(root);
        int depth = 0;

        while (!queue.isEmpty() && found.size() < MAX_NODES) {
            Node current = queue.poll();
            depth = Math.max(depth, current.depth());
            boolean currentTransport = isTransportNode(level, current.pos());
            for (BlockPos base : expansionPositions(level, current.pos())) {
                for (Direction direction : Direction.values()) {
                    BlockPos neighbor = canonical(level, base.relative(direction));
                    if (neighbor.equals(current.pos()) || !level.isLoaded(neighbor)) {
                        continue;
                    }
                    if (!isPathNode(level, neighbor)) {
                        continue;
                    }
                    // A passive container does not push into another passive container. From a
                    // chest/vault we only follow actual transport nodes (funnel, chute, belt,
                    // hopper, fan, flowing water). From a transport node we can reach the next
                    // inventory again.
                    if (!currentTransport && !isTransportNode(level, neighbor)) {
                        continue;
                    }
                    if (!currentTransport && !canBeOutputFrom(level, base, neighbor)) {
                        continue;
                    }
                    Node next = found.get(neighbor);
                    if (next == null) {
                        next = new Node(neighbor, current.depth() + 1);
                        found.put(neighbor, next);
                        queue.add(next);
                    }
                    EdgeKey key = new EdgeKey(current.pos(), neighbor);
                    if (edgeKeys.add(key)) {
                        foundEdges.add(new Edge(current.pos(), neighbor, current.depth()));
                    }
                }
            }

            // A powered fan can carry items through open air; follow its air-current direction so
            // the path does not stop at the fan block itself.
            BlockEntity currentEntity = level.getBlockEntity(current.pos());
            if (currentEntity instanceof EncasedFanBlockEntity fan) {
                Direction airflow = fan.getAirFlowDirection();
                if (airflow != null) {
                    BlockPos air = current.pos();
                    for (int step = 0; step < 16; step++) {
                        air = air.relative(airflow);
                        if (!level.isLoaded(air) || level.getBlockState(air).isSolid()) {
                            break;
                        }
                        Node next = found.get(air);
                        if (next == null) {
                            next = new Node(air, current.depth() + 1 + step);
                            found.put(air, next);
                            if (isPathNode(level, air)) {
                                queue.add(next);
                            }
                        }
                        EdgeKey key = new EdgeKey(
                                step == 0 ? current.pos() : air.relative(airflow.getOpposite()),
                                air);
                        if (edgeKeys.add(key)) {
                            foundEdges.add(new Edge(key.from(), key.to(), current.depth()));
                        }
                        if (found.size() >= MAX_NODES) {
                            break;
                        }
                    }
                }
            }
            // Water streams carry dropped items as well. This is a coarse horizontal flow trace,
            // but it connects the container/funnel to the stream instead of stopping at the bank.
            FluidState fluid = level.getFluidState(current.pos());
            if (fluid.is(FluidTags.WATER)) {
                Vec3 flow = fluid.getFlow(level, current.pos());
                int dx = (int) Math.signum(flow.x);
                int dz = (int) Math.signum(flow.z);
                if (dx != 0 || dz != 0) {
                    BlockPos water = current.pos();
                    for (int step = 0; step < 16; step++) {
                        water = water.offset(dx, 0, dz);
                        if (!level.isLoaded(water) || !level.getFluidState(water).is(FluidTags.WATER)) {
                            break;
                        }
                        Node next = found.get(water);
                        if (next == null) {
                            next = new Node(water, current.depth() + 1 + step);
                            found.put(water, next);
                            queue.add(next);
                        }
                        EdgeKey key = new EdgeKey(water.offset(-dx, 0, -dz), water);
                        if (edgeKeys.add(key)) {
                            foundEdges.add(new Edge(key.from(), key.to(), current.depth()));
                        }
                        if (found.size() >= MAX_NODES) {
                            break;
                        }
                    }
                }
            }
        }

        if (found.size() <= 1) {
            return false;
        }

        active = true;
        start = source;
        nodes = List.copyOf(found.values());
        edges = List.copyOf(foundEdges);
        maxDepth = Math.max(1, depth);
        startedAt = System.currentTimeMillis();
        return true;
    }

    private static BlockPos canonical(Level level, BlockPos pos) {
        BlockEntity entity = level.getBlockEntity(pos);
        if (entity instanceof ItemVaultBlockEntity vault) {
            BlockPos controller = vault.getController();
            if (controller != null && level.isLoaded(controller)) {
                return controller;
            }
        }
        return pos;
    }

    /**
     * A multi-block vault is one logical node. Expansion still has to inspect every vault block,
     * otherwise a funnel attached to a non-controller segment would be missed.
     */
    private static List<BlockPos> expansionPositions(Level level, BlockPos pos) {
        if (!(level.getBlockEntity(pos) instanceof ItemVaultBlockEntity)) {
            return List.of(pos);
        }
        Set<BlockPos> seen = new HashSet<>();
        List<BlockPos> result = new ArrayList<>();
        ArrayDeque<BlockPos> queue = new ArrayDeque<>();
        queue.add(pos);
        while (!queue.isEmpty() && result.size() < 64) {
            BlockPos current = queue.poll();
            if (!seen.add(current)) {
                continue;
            }
            result.add(current);
            for (Direction direction : Direction.values()) {
                BlockPos neighbor = current.relative(direction);
                if (!neighbor.equals(pos) && level.getBlockEntity(neighbor) instanceof ItemVaultBlockEntity) {
                    queue.add(neighbor);
                }
            }
        }
        return result;
    }

    private static IItemHandler handlerAt(Level level, BlockPos pos) {
        if (!level.isLoaded(pos)) {
            return null;
        }
        IItemHandler handler = level.getCapability(Capabilities.ItemHandler.BLOCK, pos, null);
        if (handler != null) {
            return handler;
        }
        for (Direction side : Direction.values()) {
            handler = level.getCapability(Capabilities.ItemHandler.BLOCK, pos, side);
            if (handler != null) {
                return handler;
            }
        }
        return null;
    }

    /**
     * Funnels, chutes and belts do not always expose an IItemHandler on the block itself; they are
     * item-transport nodes and must still participate in the downstream path.
     */
    /**
     * Avoid treating every adjacent belt/funnel as an output. Directional transport nodes must
     * actually point away from the container; an inserting funnel or a belt moving toward the
     * container is an input and must not be highlighted as a downstream path.
     */
    private static boolean canBeOutputFrom(Level level, BlockPos container, BlockPos transport) {
        BlockEntity entity = level.getBlockEntity(transport);
        if (entity instanceof BeltBlockEntity belt) {
            Vec3i movement = belt.getMovementDirection(true);
            int dx = transport.getX() - container.getX();
            int dz = transport.getZ() - container.getZ();
            return movement.getX() * dx + movement.getZ() * dz > 0;
        }
        if (entity instanceof FunnelBlockEntity) {
            BlockState state = level.getBlockState(transport);
            return state.hasProperty(FunnelBlock.EXTRACTING)
                    && state.getValue(FunnelBlock.EXTRACTING);
        }
        if (entity instanceof HopperBlockEntity) {
            return transport.getY() < container.getY();
        }
        return true;
    }

    private static boolean isPathNode(Level level, BlockPos pos) {
        return handlerAt(level, pos) != null || isTransportNode(level, pos);
    }

    private static boolean isTransportNode(Level level, BlockPos pos) {
        if (!level.isLoaded(pos)) {
            return false;
        }
        BlockEntity entity = level.getBlockEntity(pos);
        return entity instanceof FunnelBlockEntity
                || entity instanceof ChuteBlockEntity
                || entity instanceof BeltBlockEntity
                || entity instanceof HopperBlockEntity
                || entity instanceof EncasedFanBlockEntity
                || level.getFluidState(pos).is(FluidTags.WATER);
    }

    public static void clear() {
        active = false;
        nodes = List.of();
        edges = List.of();
        start = BlockPos.ZERO;
        startedAt = 0L;
        maxDepth = 0;
    }

    public static boolean active() {
        return active;
    }

    public static BlockPos start() {
        return start;
    }

    public static List<Node> nodes() {
        return nodes;
    }

    public static List<Edge> edges() {
        return edges;
    }

    public static float progress() {
        if (!active) {
            return 0.0F;
        }
        // The graph is computed immediately. Keep the reveal animation short so a large vault does
        // not look like a 30-second BFS crawl; simulating_time remains the configured budget.
        long revealMs = Math.min(2_000L, Math.max(250L, simulationSeconds * 1_000L));
        return Math.min(1.0F, (System.currentTimeMillis() - startedAt) / (float) revealMs);
    }

    public static int maxDepth() {
        return maxDepth;
    }

    public static int simulationSeconds() {
        return simulationSeconds;
    }

    public static void setSimulationSeconds(int seconds) {
        simulationSeconds = Math.max(1, Math.min(600, seconds));
    }

    public record Node(BlockPos pos, int depth) {
    }

    public record Edge(BlockPos from, BlockPos to, int depth) {
    }

    private record EdgeKey(BlockPos from, BlockPos to) {
    }
}
