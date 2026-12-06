package dev.mcp.bridge;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.core.BlockPos;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.entity.BlockEntity;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.stream.Stream;

/**
 * Create schematic file + Schematicannon helpers.
 *
 * <p>No Create classes are linked at compile time: Create is optional, and the bridge must still
 * load in a pack without it. All cannon access is reflective and every failure is reported as data.</p>
 */
public final class SchematicTools {
    private SchematicTools() {
    }

    private static Path schematicsDir() {
        Minecraft mc = Minecraft.getInstance();
        return mc.gameDirectory.toPath().resolve("schematics").toAbsolutePath().normalize();
    }

    public static JsonObject dir(JsonObject args) {
        Path d = schematicsDir();
        JsonObject o = Json.ok();
        o.addProperty("dir", d.toString());
        o.addProperty("exists", Files.isDirectory(d));
        o.addProperty("files", countNbt(d));
        return o;
    }

    private static long countNbt(Path dir) {
        if (!Files.isDirectory(dir)) return 0;
        try (Stream<Path> s = Files.list(dir)) {
            return s.filter(p -> p.getFileName().toString().toLowerCase(Locale.ROOT).endsWith(".nbt")).count();
        } catch (Throwable t) {
            return -1;
        }
    }

    public static JsonObject list(JsonObject args) {
        Path dir = schematicsDir();
        JsonArray files = new JsonArray();
        int limit = Math.max(1, Math.min(500, Json.i(args, "limit", 200)));
        if (Files.isDirectory(dir)) {
            try (Stream<Path> s = Files.list(dir)) {
                List<Path> paths = new ArrayList<>(s
                        .filter(p -> p.getFileName().toString().toLowerCase(Locale.ROOT).endsWith(".nbt"))
                        .toList());
                paths.sort(Comparator.comparing(p -> p.getFileName().toString().toLowerCase(Locale.ROOT)));
                for (Path p : paths) {
                    if (files.size() >= limit) break;
                    JsonObject f = new JsonObject();
                    f.addProperty("name", p.getFileName().toString());
                    f.addProperty("path", p.toString());
                    try {
                        f.addProperty("bytes", Files.size(p));
                    } catch (Throwable ignored) {
                    }
                    files.add(f);
                }
            } catch (Throwable t) {
                JsonObject err = new JsonObject();
                err.addProperty("ok", false);
                err.addProperty("error", "LIST_FAILED");
                err.addProperty("message", String.valueOf(t.getMessage()));
                err.add("files", files);
                return err;
            }
        }
        JsonObject o = Json.ok();
        o.addProperty("dir", dir.toString());
        o.add("files", files);
        o.addProperty("count", files.size());
        return o;
    }

    public static JsonObject install(JsonObject args) {
        String source = Json.str(args, "source", "");
        if (source.isBlank()) throw Errors.internal("source is required");
        Path src = Path.of(source).toAbsolutePath().normalize();
        if (!Files.isRegularFile(src)) throw Errors.unsupported("source is not a file: " + src);
        String name = Json.str(args, "name", src.getFileName().toString());
        name = sanitize(name);
        Path dir = schematicsDir();
        try {
            Files.createDirectories(dir);
            Path target = dir.resolve(name).normalize();
            if (!target.startsWith(dir)) throw Errors.unsupported("target escapes schematics dir");
            boolean overwrite = Json.b(args, "overwrite", false);
            if (Files.exists(target) && !overwrite) {
                throw Errors.unsupported("target exists (set overwrite=true): " + target);
            }
            long bytes = Files.size(src);
            if (bytes > 32L * 1024 * 1024) throw Errors.unsupported("schematic is larger than 32 MB");
            Files.copy(src, target, StandardCopyOption.REPLACE_EXISTING);
            // The client reads <gameDir>/schematics, but the Schematicannon loads on the logical
            // server from uploaded_schematics/<owner>/<file>. Keep both copies in sync.
            String owner = Json.str(args, "owner",
                    Minecraft.getInstance().player == null ? "player" : Minecraft.getInstance().player.getGameProfile().getName());
            String safeOwner = owner.replaceAll("[^A-Za-z0-9._-]", "_");
            Path uploadedDir = Minecraft.getInstance().gameDirectory.toPath()
                    .resolve("schematics").resolve("uploaded").resolve(safeOwner).toAbsolutePath().normalize();
            Files.createDirectories(uploadedDir);
            Path uploaded = uploadedDir.resolve(name).normalize();
            if (!uploaded.startsWith(uploadedDir)) throw Errors.unsupported("uploaded target escapes dir");
            Files.copy(src, uploaded, StandardCopyOption.REPLACE_EXISTING);
            JsonObject o = Json.ok();
            o.addProperty("name", target.getFileName().toString());
            o.addProperty("path", target.toString());
            o.addProperty("uploadedPath", uploaded.toString());
            o.addProperty("dir", dir.toString());
            o.addProperty("bytes", bytes);
            o.addProperty("overwritten", overwrite && Files.exists(target));
            return o;
        } catch (Errors.BridgeException e) {
            throw e;
        } catch (Throwable t) {
            throw Errors.internal("install failed: " + t.getMessage());
        }
    }

    private static String sanitize(String input) {
        String s = input == null ? "" : input.trim();
        if (s.isEmpty()) s = "blueprint.nbt";
        // basename only, no traversal
        s = s.replace('\\', '/');
        int slash = s.lastIndexOf('/');
        if (slash >= 0) s = s.substring(slash + 1);
        s = s.replaceAll("[^A-Za-z0-9._() \\-]", "_").trim();
        if (s.isEmpty()) s = "blueprint.nbt";
        if (!s.toLowerCase(Locale.ROOT).endsWith(".nbt")) s += ".nbt";
        if (s.length() > 120) s = s.substring(0, 116) + ".nbt";
        return s;
    }

    public static JsonObject cannonStatus(JsonObject args) {
        Minecraft mc = Minecraft.getInstance();
        if (mc.level == null || mc.player == null) throw Errors.notLoaded("the player is not in a world");
        BlockPos pos = new BlockPos(Json.i(args, "x", 0), Json.i(args, "y", 0), Json.i(args, "z", 0));
        BlockEntity be = mc.level.getBlockEntity(pos);
        if (be == null) throw Errors.unsupported("no block entity at " + pos.toShortString());
        String cls = be.getClass().getName();
        if (!cls.contains("SchematicannonBlockEntity")) {
            throw Errors.unsupported("not a Schematicannon: " + cls);
        }
        JsonObject o = Json.ok();
        o.addProperty("blockEntity", cls);
        o.addProperty("pos", pos.toShortString());
        addField(o, be, "state");
        addField(o, be, "statusMsg");
        addField(o, be, "blocksPlaced");
        addField(o, be, "blocksToPlace");
        addField(o, be, "remainingFuel");
        addField(o, be, "positionNotLoaded");
        addField(o, be, "hasCreativeCrate");
        addField(o, be, "schematicProgress");
        addField(o, be, "missingItem");
        try {
            Field invF = findField(be.getClass(), "inventory");
            if (invF != null) {
                invF.setAccessible(true);
                Object inv = invF.get(be);
                if (inv != null) {
                    Object n = inv.getClass().getMethod("getSlots").invoke(inv);
                    int slots = n instanceof Number num ? num.intValue() : 5;
                    JsonArray arr = new JsonArray();
                    for (int i = 0; i < slots; i++) {
                        Object st = inv.getClass().getMethod("getStackInSlot", int.class).invoke(inv, i);
                        if (st instanceof ItemStack stack && !stack.isEmpty()) {
                            JsonObject s = GameState.stack(stack);
                            s.addProperty("slot", i);
                            arr.add(s);
                        }
                    }
                    o.add("inventory", arr);
                }
            }
        } catch (Throwable t) {
            o.addProperty("inventoryError", String.valueOf(t.getMessage()));
        }
        try {
            Field pf = findField(be.getClass(), "printer");
            if (pf != null) {
                pf.setAccessible(true);
                Object printer = pf.get(be);
                if (printer != null) {
                    JsonObject p = new JsonObject();
                    p.addProperty("loaded", (boolean) printer.getClass().getMethod("isLoaded").invoke(printer));
                    p.addProperty("errored", (boolean) printer.getClass().getMethod("isErrored").invoke(printer));
                    Object anchor = printer.getClass().getMethod("getAnchor").invoke(printer);
                    p.addProperty("anchor", String.valueOf(anchor));
                    try {
                        Object cur = printer.getClass().getMethod("getCurrentTarget").invoke(printer);
                        p.addProperty("currentTarget", String.valueOf(cur));
                    } catch (Throwable ignored) {
                    }
                    o.add("printer", p);
                }
            }
        } catch (Throwable t) {
            o.addProperty("printerError", String.valueOf(t.getMessage()));
        }
        return o;
    }

    private static void addField(JsonObject o, Object target, String name) {
        try {
            Field f = findField(target.getClass(), name);
            if (f == null) return;
            f.setAccessible(true);
            Object v = f.get(target);
            if (v == null) {
                o.add(name, null);
            } else if (v instanceof Number n) {
                o.addProperty(name, n);
            } else if (v instanceof Boolean b) {
                o.addProperty(name, b);
            } else if (v instanceof ItemStack stack) {
                o.add(name, GameState.stack(stack));
            } else {
                o.addProperty(name, String.valueOf(v));
            }
        } catch (Throwable ignored) {
        }
    }

    private static Field findField(Class<?> c, String name) {
        Class<?> k = c;
        while (k != null && k != Object.class) {
            try {
                return k.getDeclaredField(name);
            } catch (NoSuchFieldException ignored) {
                k = k.getSuperclass();
            }
        }
        return null;
    }
}
