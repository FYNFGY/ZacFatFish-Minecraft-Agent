package dev.mcp.bridge;

import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.Vec3;
import net.neoforged.neoforge.network.PacketDistributor;

import java.lang.reflect.Constructor;
import java.lang.reflect.Method;
import java.util.Collection;

/**
 * Ph8 M2.2 Create specialisation: speed controllers expose a ScrollValueBehaviour instead of a normal
 * container screen. This adapter reads/writes that behaviour directly, so CR does not need to open a
 * canvas GUI or use OCR.
 */
public final class CreateAdapter {
    private CreateAdapter() {
    }

    public static JsonObject scroll(BlockPos pos, int requested) {
        ClientLevel level = Minecraft.getInstance().level;
        if (level == null) throw Errors.notLoaded("not in a world");
        BlockEntity be = level.getBlockEntity(pos);
        if (be == null) throw Errors.internal("no block entity at " + pos.toShortString());
        try {
            Method all = be.getClass().getMethod("getAllBehaviours");
            Object value = all.invoke(be);
            if (value instanceof Collection<?> behaviours) {
                for (Object b : behaviours) {
                    if (b == null) continue;
                    String name = b.getClass().getName();
                    if (!name.endsWith("ScrollValueBehaviour")) continue;
                    Method set = b.getClass().getMethod("setValue", int.class);
                    Method get = b.getClass().getMethod("getValue");
                    int before = (int) get.invoke(b);
                    int target = requested;
                    Object between = b.getClass().getMethod("between", int.class, int.class);
                    // no direct min/max accessor; clamp through the behaviour's own setter callback.
                    set.invoke(b, target);
                    int after = (int) get.invoke(b);
                    JsonObject o = Json.ok();
                    // The direct setter only updates the client BlockEntity. Create's server-side
                    // speed behaviour is authoritative, so send the same ValueSettingsPacket a
                    // real scroll/GUI edit would send.
                    try {
                        Object netId = b.getClass().getMethod("netId").invoke(b);
                        int id = netId instanceof Number n ? n.intValue() : 0;
                        Class<?> packetClass = Class.forName(
                                "com.simibubi.create.foundation.blockEntity.behaviour.ValueSettingsPacket");
                        Constructor<?> ctor = packetClass.getConstructor(
                                BlockPos.class, int.class, int.class, InteractionHand.class,
                                BlockHitResult.class, Direction.class, boolean.class, int.class);
                        BlockHitResult hit = new BlockHitResult(Vec3.atCenterOf(pos), Direction.UP, pos, false);
                        int row = target < 0 ? 0 : 1;
                        int packetValue = Math.max(1, Math.abs(target));
                        Object packet = ctor.newInstance(pos, row, packetValue, null, hit,
                                Direction.UP, false, id);
                        PacketDistributor.sendToServer((CustomPacketPayload) packet);
                        o.addProperty("packetSent", true);
                    } catch (Throwable packetError) {
                        o.addProperty("packetSent", false);
                        o.addProperty("packetError", String.valueOf(packetError.getMessage()));
                    }
                    o.addProperty("before", before);
                    o.addProperty("after", after);
                    o.addProperty("value", target);
                    o.addProperty("pos", pos.toShortString());
                    o.addProperty("behaviour", name);
                    return o;
                }
            }
        } catch (Throwable t) {
            throw new Errors.BridgeException(Errors.INTERNAL, "Create scroll adapter failed: " + t.getMessage());
        }
        throw new Errors.BridgeException(Errors.UNSUPPORTED, "no ScrollValueBehaviour at " + pos.toShortString());
    }

    public static JsonObject probe(BlockPos pos) {
        ClientLevel level = Minecraft.getInstance().level;
        if (level == null) throw Errors.notLoaded("not in a world");
        BlockEntity be = level.getBlockEntity(pos);
        if (be == null) throw Errors.internal("no block entity at " + pos.toShortString());
        JsonObject o = Json.ok();
        o.addProperty("blockEntity", be.getClass().getName());
        String cls = be.getClass().getName();
        if (cls.contains("DepotBlockEntity")) {
            try {
                Object held = be.getClass().getMethod("getHeldItem").invoke(be);
                if (held instanceof ItemStack stack) {
                    o.addProperty("kind", "depot");
                    o.add("heldItem", GameState.stack(stack));
                }
            } catch (Throwable t) {
                o.addProperty("heldError", String.valueOf(t.getMessage()));
            }
        } else if (cls.contains("DeployerBlockEntity") || cls.contains("ArmBlockEntity")) {
            try {
                Class<?> c = be.getClass();
                while (c != null && c != Object.class) {
                    for (java.lang.reflect.Field f : c.getDeclaredFields()) {
                        if (!f.getName().equals("heldItem")) continue;
                        f.setAccessible(true);
                        Object held = f.get(be);
                        if (held instanceof ItemStack stack) {
                            o.addProperty("kind", cls.contains("Deployer") ? "deployer" : "mechanical_arm");
                            o.add("heldItem", GameState.stack(stack));
                        }
                    }
                    c = c.getSuperclass();
                }
            } catch (Throwable t) {
                o.addProperty("heldError", String.valueOf(t.getMessage()));
            }
        }
        try {
            Method all = be.getClass().getMethod("getAllBehaviours");
            Object value = all.invoke(be);
            if (value instanceof Collection<?> behaviours) {
                for (Object b : behaviours) {
                    if (b == null) continue;
                    String name = b.getClass().getName();
                    if (!name.endsWith("ScrollValueBehaviour")) continue;
                    Object v = b.getClass().getMethod("getValue").invoke(b);
                    o.addProperty("behaviour", name);
                    o.addProperty("value", v instanceof Number n ? n.intValue() : -1);
                    return o;
                }
            }
        } catch (Throwable t) {
            o.addProperty("error", String.valueOf(t.getMessage()));
        }
        return o;
    }
}
