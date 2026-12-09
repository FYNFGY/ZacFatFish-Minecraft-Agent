package dev.mcp.bridge;

import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.Vec3;

/**
 * Vanilla "tower up": jump, then place the held block under the feet at the top of the jump, land on it
 * and repeat. Every block is verified before the next jump, so a rejected placement stops cleanly.
 */
public final class TowerJob implements Jobs.TickTask {
    private final int blocks;
    private String item;
    private int placed;
    private final java.util.List<BlockPos> headroom = new java.util.ArrayList<>();
    private BlockMiner headroomMiner;
    private int phase;
    private int ticks;
    private BlockPos support;
    private double startY;
    private final boolean force;

    public TowerJob(int blocks, String item) {
        this(blocks, item, false);
    }

    public TowerJob(int blocks, String item, boolean force) {
        this.blocks = MathUtil.clamp(blocks, 1, 64);
        this.item = item;
        this.force = force;
    }

    @Override
    public void start(Jobs.Job job) {
        CombatUtil.closeGui();
        job.metric("total", blocks);
        job.metric("placed", 0);
        Minecraft mc = Minecraft.getInstance();
        LocalPlayer player = mc.player;
        if (player == null || mc.level == null) {
            throw Errors.notLoaded("the player is not in a world");
        }
        startY = player.getY();
        job.metric("startY", MathUtil.round2(startY));
        // Towering only works when the feet rest on a full block: on stairs/slabs the jump window
        // can never clear the next block. Fail fast with the reason instead of spinning to timeout.
        BlockPos below = player.blockPosition().below();
        BlockState floor = mc.level.getBlockState(below);
        double floorHeight = floor.getCollisionShape(mc.level, below).max(Direction.Axis.Y);
        if (floorHeight < 0.99) {
            throw Errors.unsupported("the tower needs a full block floor, standing on "
                    + net.minecraft.core.registries.BuiltInRegistries.BLOCK.getKey(floor.getBlock())
                    + " (height " + MathUtil.round2(floorHeight) + ")");
        }
        // `item` is optional. Never fall back to "first non-empty hotbar slot": that is often a
        // sword/pickaxe, so useItemOn succeeds as a use but never places a block. Pick a real
        // BlockItem from the hotbar and remember its id for all placement attempts.
        if (item == null || item.isBlank()) {
            for (int i = 0; i < 9; i++) {
                var stack = player.getInventory().getItem(i);
                if (stack.isEmpty() || !(stack.getItem() instanceof net.minecraft.world.item.BlockItem)) {
                    continue;
                }
                item = net.minecraft.core.registries.BuiltInRegistries.ITEM.getKey(stack.getItem()).toString();
                break;
            }
        }
        if (item == null || item.isBlank()) {
            throw Errors.unsupported("tower needs a placeable block item in the hotbar; put dirt/cobblestone there first (item can be omitted)");
        }
        if (Actions.findItemSlot(player, item) < 0) {
            throw Errors.unsupported("tower item is not in the hotbar: " + item);
        }
        job.metric("blockItem", item);
        Jobs manager = BridgeRuntime.jobs;
        if (manager != null) {
            manager.cancelTool("path_to");
        }
        BaritoneControl.cancel();
        // The jump needs ~3 blocks of headroom; mine whatever blocks the ceiling within that window.
        for (int dy = 2; dy <= 4; dy++) {
            BlockPos p = new BlockPos(player.blockPosition().getX(), player.blockPosition().getY() + dy, player.blockPosition().getZ());
            BlockState s = mc.level.getBlockState(p);
            if (!s.isAir() && !s.canBeReplaced()) {
                headroom.add(p);
            }
        }
        job.metric("headroomBlocks", headroom.size());
    }

    /** First solid block in the 3-cell window above the head, or null when the window is clear. */
    private BlockPos ceilingBlocker(LocalPlayer player, ClientLevel level) {
        BlockPos feet = player.blockPosition();
        for (int dy = 2; dy <= 4; dy++) {
            BlockPos p = new BlockPos(feet.getX(), feet.getY() + dy, feet.getZ());
            BlockState s = level.getBlockState(p);
            if (s.isAir() || s.canBeReplaced()) {
                continue;
            }
            return p;
        }
        return null;
    }

    /**
     * 0 = clear, 1 = a soft block was queued for mining, 2 = a hard ceiling blocks the jump (give up:
     * pillaring inside a tunnel would mean tunnelling through rock, which is what stairs are for).
     */
    private int headroomState(LocalPlayer player, ClientLevel level) {
        BlockPos feet = player.blockPosition();
        for (int dy = 2; dy <= 4; dy++) {
            BlockPos p = new BlockPos(feet.getX(), feet.getY() + dy, feet.getZ());
            BlockState s = level.getBlockState(p);
            if (s.isAir() || s.canBeReplaced()) {
                continue;
            }
            float hardness = s.getDestroySpeed(level, p);
            if (hardness > 1.2f) {
                return 2;
            }
            if (!headroom.contains(p)) {
                headroom.add(p);
            }
            return 1;
        }
        return 0;
    }

    @Override
    public void tick(Jobs.Job job) {
        Minecraft mc = Minecraft.getInstance();
        LocalPlayer player = mc.player;
        if (player == null || mc.level == null) {
            job.fail(Errors.DISCONNECTED, "the player left the world");
            return;
        }
        if (placed >= blocks) {
            double rise = player.getY() - startY;
            if (rise < blocks - 0.25) {
                job.metric("placed", placed);
                job.metric("startY", MathUtil.round2(startY));
                job.metric("actualY", MathUtil.round2(player.getY()));
                job.fail(Errors.NO_PROGRESS, "tower placed " + placed + "/" + blocks
                        + " but only rose " + MathUtil.round2(rise) + " blocks (startY="
                        + MathUtil.round2(startY) + ", y=" + MathUtil.round2(player.getY()) + ")");
                return;
            }
            JsonObject result = new JsonObject();
            result.addProperty("placed", placed);
            result.addProperty("y", MathUtil.round2(player.getY()));
            result.addProperty("rise", MathUtil.round2(rise));
            job.succeed(result);
            return;
        }
        if (!force) {
            MovementSafety.Risk risk = MovementSafety.checkColumn(mc.level, player.blockPosition());
            if (risk != null) {
                player.setDeltaMovement(0.0, player.getDeltaMovement().y, 0.0);
                job.fail(risk.code, risk.message);
                return;
            }
        }
        // Water interrupt: mining the ceiling can open a water pocket and wash the player away; the
        // building logic must stop at once instead of fighting the current.
        if (Actions.touchingWater(player, mc.level)) {
            job.fail(Errors.WATER_RISK, "water reached the player while building - aborted at "
                    + player.blockPosition().toShortString());
            return;
        }
        // Clear the ceiling first: the jump needs ~3 blocks of headroom or the placement window is
        // never reached (this used to loop silently for minutes). Stone/deepslate ceilings are mined
        // (escape from a cave); harder blocks (obsidian, bedrock) still stop the job.
        BlockPos blocker = ceilingBlocker(player, mc.level);
        if (blocker != null) {
            float hardness = mc.level.getBlockState(blocker).getDestroySpeed(mc.level, blocker);
            if (hardness > 4.0f || hardness < 0) {
                job.fail(Errors.BLOCKED, "ceiling too low ("
                        + net.minecraft.core.registries.BuiltInRegistries.BLOCK.getKey(mc.level.getBlockState(blocker).getBlock())
                        + ") - use stairs instead of pillaring underground");
                return;
            }
            job.metric("ceilingMined", blocker.toShortString());
            if (!headroom.contains(blocker)) {
                headroom.add(blocker);
            }
        }
        if (!headroom.isEmpty()) {
            if (headroomMiner == null) {
                headroomMiner = new BlockMiner(headroom.get(0));
            }
            BlockMiner.Outcome outcome = headroomMiner.tick(player, mc.level);
            if (outcome == BlockMiner.Outcome.DONE || outcome == BlockMiner.Outcome.ALREADY_DONE) {
                headroom.remove(0);
                headroomMiner = null;
                job.metric("headroomLeft", headroom.size());
            } else if (outcome == BlockMiner.Outcome.FAILED) {
                job.fail(headroomMiner.code(), "headroom: " + headroomMiner.detail());
            }
            return;
        }
        switch (phase) {
            case 0 -> {
                if (!player.onGround()) {
                    return;
                }
                // Stand in the middle of the column: a player hugging an edge catches the ceiling edge and
                // the jump/placement silently fails.
                BlockPos column = player.blockPosition();
                double cx = column.getX() + 0.5;
                double cz = column.getZ() + 0.5;
                double offX = cx - player.getX();
                double offZ = cz - player.getZ();
                if (Math.abs(offX) > 0.06 || Math.abs(offZ) > 0.06) {
                    player.setDeltaMovement(offX * 0.35, player.getDeltaMovement().y, offZ * 0.35);
                    player.hurtMarked = true;
                    ticks++;
                    if (ticks > 40) {
                        job.fail(Errors.NO_PROGRESS, "could not centre on the column at "
                                + player.blockPosition().toShortString());
                    }
                    return;
                }
                int slot = Actions.findItemSlot(player, item);
                if (slot < 0) {
                    failPlacement(job, "no matching block item in the hotbar after " + placed + " placed");
                    return;
                }
                Actions.selectSlot(player, slot);
                support = player.blockPosition().below();
                player.jumpFromGround();
                phase = 1;
                ticks = 0;
            }
            case 1 -> {
                ticks++;
                if (player.getY() >= support.getY() + 2.02 && ticks >= 4) {
                    int slot = Actions.findItemSlot(player, item);
                    if (slot < 0) {
                        failPlacement(job, "no matching block item in the hotbar after " + placed + " placed");
                        return;
                    }
                    Actions.selectSlot(player, slot);
                    BlockHitResult hit = new BlockHitResult(Vec3.atCenterOf(support), Direction.UP, support, false);
                    net.minecraft.world.InteractionResult result = mc.gameMode.useItemOn(player, InteractionHand.MAIN_HAND, hit);
                    player.swing(InteractionHand.MAIN_HAND);
                    if (result == net.minecraft.world.InteractionResult.FAIL) {
                        // One failed placement is terminal; do not retry the same jump forever.
                        failPlacement(job, "useItemOn returned FAIL");
                        return;
                    }
                    phase = 2;
                    ticks = 0;
                } else if (ticks > 20) {
                    // Missed the window: something above the head (leaves, a ceiling) clipped the jump.
                    // Queue it for mining instead of silently retrying the same jump forever.
                    BlockPos ceiling = player.blockPosition().above(2);
                    if (!mc.level.getBlockState(ceiling).isAir()
                            && !mc.level.getBlockState(ceiling).canBeReplaced()
                            && !headroom.contains(ceiling)) {
                        headroom.add(ceiling);
                        job.metric("headroomQueued", ceiling.toShortString());
                    }
                    phase = 0;
                    ticks = 0;
                }
            }
            case 2 -> {
                ticks++;
                BlockState placedState = mc.level.getBlockState(support.above());
                if (placedState.isAir()) {
                    // Give the server one/two ticks to echo the block, then fail. Retrying would hide
                    // the exact placement that failed and keep the caller waiting for a timeout.
                    if (player.onGround() || ticks >= 3) {
                        failPlacement(job, "the tower block did not appear at " + support.above().toShortString());
                    }
                    return;
                }
                String placedId = net.minecraft.core.registries.BuiltInRegistries.ITEM
                        .getKey(placedState.getBlock().asItem()).toString();
                if (!placedId.equals(item)) {
                    failPlacement(job, "wrong block at " + support.above().toShortString()
                            + ": expected " + item + ", found " + placedId);
                    return;
                }
                if (player.onGround()) {
                    if (player.getY() < support.getY() + 1.80) {
                        failPlacement(job, "landed at y=" + MathUtil.round2(player.getY())
                                + " instead of the new block at " + support.above().toShortString());
                        return;
                    }
                    placed++;
                    job.metric("placed", placed);
                    job.metric("y", MathUtil.round2(player.getY()));
                    job.progress(Math.min(99, placed * 100 / Math.max(1, blocks)));
                    phase = 0;
                    ticks = 0;
                } else if (ticks > 40) {
                    job.metric("placed", placed);
                    job.fail(Errors.INTERNAL, "did not land on the new tower block at "
                            + support.above().toShortString() + " after " + placed + "/" + blocks + " placed");
                }
            }
            default -> {
            }
        }
    }

    /** A single rejected placement is terminal and carries the exact position + progress. */
    private void failPlacement(Jobs.Job job, String why) {
        job.metric("placed", placed);
        String at = support == null ? "unknown" : support.above().toShortString();
        job.fail(Errors.SERVER_REJECTED, "tower placement failed at " + at
                + " after " + placed + "/" + blocks + " placed: " + why);
    }

    @Override
    public void cancel(Jobs.Job job) {
        // nothing to undo; the client keeps whatever blocks were already placed
    }
}

