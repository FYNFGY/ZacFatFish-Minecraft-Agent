package dev.mcp.linkoverlay;

import com.simibubi.create.content.kinetics.belt.BeltBlockEntity;
import com.simibubi.create.content.kinetics.fan.EncasedFanBlockEntity;
import com.simibubi.create.content.logistics.chute.ChuteBlockEntity;
import com.simibubi.create.content.logistics.funnel.FunnelBlockEntity;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.tags.FluidTags;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.material.FluidState;
import net.minecraft.world.phys.Vec3;
import net.neoforged.neoforge.capabilities.Capabilities;
import net.neoforged.neoforge.items.IItemHandler;

import java.util.ArrayDeque;
import java.util.ArrayList;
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

        Node root = new Node(source, 0);
        found.put(source, root);
        queue.add(root);
        int depth = 0;

        while (!queue.isEmpty() && found.size() < MAX_NODES) {
            Node current = queue.poll();
            depth = Math.max(depth, current.depth());
            for (Direction direction : Direction.values()) {
                BlockPos neighbor = current.pos().relative(direction);
                if (!level.isLoaded(neighbor)) {
                    continue;
                }
                if (!isPathNode(level, neighbor)) {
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
    private static boolean isPathNode(Level level, BlockPos pos) {
        if (handlerAt(level, pos) != null) {
            return true;
        }
        BlockEntity entity = level.getBlockEntity(pos);
        return entity instanceof FunnelBlockEntity
                || entity instanceof ChuteBlockEntity
                || entity instanceof BeltBlockEntity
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
        long durationMs = Math.max(1, simulationSeconds) * 1000L;
        return Math.min(1.0F, (System.currentTimeMillis() - startedAt) / (float) durationMs);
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
