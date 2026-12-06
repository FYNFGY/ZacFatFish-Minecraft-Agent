package dev.mcp.bridge;

import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Registry;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.core.registries.Registries;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.level.biome.Biome;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.dimension.DimensionType;
import net.minecraft.world.level.levelgen.Heightmap;
import net.minecraft.world.level.material.MapColor;
import net.minecraft.world.phys.AABB;
import net.neoforged.fml.ModList;

import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.File;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import javax.imageio.ImageIO;

/**
 * M2 map integration.
 *
 * <p>Primary path: call Xaero's own {@code xaero.map.file.export.PNGExporter} reflectively and
 * compose its exported tiles into {@code zff_map/query_xaero_map.png}. This keeps Xaero's map
 * colours, slopes and lighting when Xaero is installed. Xaero classes are never linked at compile
 * time. If Xaero is absent or its exporter is not prepared, a deterministic surface/layer
 * renderer (hillshade + 5-block contours) is used as a fallback.</p>
 */
public final class XaeroMapSupport {
    public static final String MAP_FILE = "query_xaero_map.png";
    private static final int PX = 16;
    /** Contour interval in blocks (user-facing "登高线步长"). */
    private static final int CONTOUR_STEP = 5;

    private XaeroMapSupport() {
    }

    public static boolean installed() {
        try {
            return ModList.get().isLoaded("xaerominimap") || ModList.get().isLoaded("xaeroworldmap");
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static boolean minimap() {
        try {
            return ModList.get().isLoaded("xaerominimap");
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static boolean worldmap() {
        try {
            return ModList.get().isLoaded("xaeroworldmap");
        } catch (Throwable ignored) {
            return false;
        }
    }

    /** `map_status` RPC and bridge_info/status payload. Xaero is informational only. */
    public static JsonObject status() {
        JsonObject o = Json.ok();
        o.addProperty("installed", installed());
        o.addProperty("minimap", minimap());
        o.addProperty("worldmap", worldmap());
        // The map generator is Bridge-owned and must work without Xaero.
        o.addProperty("available", true);
        o.addProperty("dependency", "none");
        o.addProperty("worldSession", BridgeRuntime.worldSession());
        o.addProperty("source", installed() ? "xaero_png_exporter" : "bridge_surface_scan");
        if (!installed()) {
            o.addProperty("note", "Xaero not installed; generic map still available");
        }
        return o;
    }

    /**
     * Try Xaero's own PNG exporter first. It renders the exact Xaero map tiles/slopes/colors
     * into a framebuffer instead of our block-surface approximation. The classes are accessed
     * reflectively so Xaero remains optional and the custom fallback still works without it.
     */
    private static JsonObject tryXaeroExport(ClientLevel level, int chunks, BlockPos center, String mode) {
        if (!installed()) return xaeroFailure("not_installed");
        if ("Layered".equals(mode)) return xaeroFailure("layered_uses_custom");
        Path gameDir = Minecraft.getInstance().gameDirectory.toPath();
        Path exportDir = gameDir.resolve("zff_map").resolve("xaero_export");
        Path target = gameDir.resolve("zff_map").resolve(MAP_FILE);
        Set<String> before;
        try {
            Files.createDirectories(exportDir);
            try (Stream<Path> list = Files.list(exportDir)) {
                before = list.map(p -> p.getFileName().toString()).collect(Collectors.toSet());
            }
        } catch (Throwable t) {
            return xaeroFailure("export_dir: " + t.getMessage());
        }
        try {
            Class<?> sessionClass = Class.forName("xaero.map.WorldMapSession");
            Object session = sessionClass.getMethod("getCurrentSession").invoke(null);
            if (session == null) return xaeroFailure("xaero_session_null");
            if (!Boolean.TRUE.equals(sessionClass.getMethod("isUsable").invoke(session))) {
                return xaeroFailure("xaero_session_not_usable");
            }
            Object processor = sessionClass.getMethod("getMapProcessor").invoke(session);
            if (processor == null) return xaeroFailure("xaero_map_processor_null");

            Class<?> processorClass = Class.forName("xaero.map.MapProcessor");
            Class<?> exporterClass = Class.forName("xaero.map.file.export.PNGExporter");
            Class<?> selectionClass = Class.forName("xaero.map.gui.MapTileSelection");
            Class<?> oldFormatClass = Class.forName("xaero.map.file.OldFormatSupport");
            Object exporter = exporterClass.getConstructor(Path.class).newInstance(exportDir);

            // MapTileSelection uses chunk coordinates; PNGExporter expands each selected chunk
            // to its 16x16 blocks.
            int startChunkX = (center.getX() >> 4) - chunks / 2;
            int startChunkZ = (center.getZ() >> 4) - chunks / 2;
            int endChunkX = startChunkX + chunks - 1;
            int endChunkZ = startChunkZ + chunks - 1;
            Object selection = selectionClass.getConstructor(int.class, int.class)
                    .newInstance(startChunkX, startChunkZ);
            selectionClass.getMethod("setEnd", int.class, int.class).invoke(selection, endChunkX, endChunkZ);
            Object oldFormat = oldFormatClass.getConstructor().newInstance();
            Object biomes = level.registryAccess().registryOrThrow(Registries.BIOME);
            Object dimensions = level.registryAccess().registryOrThrow(Registries.DIMENSION_TYPE);

            Method export = exporterClass.getMethod("export", processorClass, Registry.class, Registry.class,
                    selectionClass, oldFormatClass);
            // Force the surface layer. The player may be deep underground, in which case Xaero's
            // current cave layer would export a mostly-black cave slice instead of the terrain map.
            Field caveLayerField = null;
            int oldCaveLayer = Integer.MAX_VALUE;
            try {
                caveLayerField = processorClass.getDeclaredField("currentCaveLayer");
                caveLayerField.setAccessible(true);
                oldCaveLayer = caveLayerField.getInt(processor);
            } catch (Throwable ignored) {
                caveLayerField = null;
            }
            Object result;
            try {
                if (caveLayerField != null) caveLayerField.setInt(processor, Integer.MAX_VALUE);
                result = export.invoke(exporter, processor, biomes, dimensions, selection, oldFormat);
            } finally {
                if (caveLayerField != null) {
                    try { caveLayerField.setInt(processor, oldCaveLayer); } catch (Throwable ignored) { }
                }
            }
            Object type = result.getClass().getMethod("getType").invoke(result);
            if (!"SUCCESS".equals(String.valueOf(type))) {
                return xaeroFailure("xaero_export_" + type);
            }
            Path folder = (Path) result.getClass().getMethod("getFolderToOpen").invoke(result);
            if (folder == null) return xaeroFailure("xaero_export_no_folder");
            Path newest;
            try (Stream<Path> list = Files.list(folder)) {
                newest = list
                        .filter(p -> p.getFileName().toString().endsWith(".png"))
                        .filter(p -> !before.contains(p.getFileName().toString()))
                        .max(Comparator.comparingLong(p -> p.toFile().lastModified()))
                        .orElse(null);
            }
            if (newest == null) return xaeroFailure("xaero_export_no_png");
            BufferedImage nativeImage = ImageIO.read(newest.toFile());
            if (nativeImage == null) return xaeroFailure("xaero_export_unreadable");
            int nativeWidth = nativeImage.getWidth();
            int nativeHeight = nativeImage.getHeight();
            int targetSize = chunks * 256;
            BufferedImage scaled = new BufferedImage(targetSize, targetSize, BufferedImage.TYPE_INT_ARGB);
            Graphics2D g = scaled.createGraphics();
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            g.drawImage(nativeImage, 0, 0, targetSize, targetSize, null);
            // The Xaero export is terrain-only; add the player marker at the same centre as the
            // custom renderer so callers can locate themselves.
            int px = (center.getX() - startChunkX * 16) * PX;
            int pz = (center.getZ() - startChunkZ * 16) * PX;
            g.setColor(new java.awt.Color(0x4FC3F7));
            g.fillOval(px - 5, pz - 5, 11, 11);
            g.setColor(java.awt.Color.WHITE);
            g.drawOval(px - 5, pz - 5, 11, 11);
            g.dispose();
            boolean overwritten = Files.exists(target);
            Files.createDirectories(target.getParent());
            ImageIO.write(scaled, "png", target.toFile());
            try { Files.deleteIfExists(newest); } catch (Throwable ignored) { }
            try (Stream<Path> list = Files.list(exportDir)) {
                if (list.findAny().isEmpty()) Files.deleteIfExists(exportDir);
            } catch (Throwable ignored) { }

            JsonObject o = status().deepCopy();
            o.addProperty("ok", true);
            o.addProperty("engine", "xaero_png_exporter");
            o.addProperty("source", "xaero_png_exporter");
            o.addProperty("mode", mode);
            o.addProperty("a", chunks);
            o.addProperty("chunks", chunks);
            o.addProperty("blocks", chunks * 16);
            o.add("center", Json.intArray(center.getX(), center.getY(), center.getZ()));
            o.addProperty("width", targetSize);
            o.addProperty("height", targetSize);
            o.addProperty("nativeWidth", nativeWidth);
            o.addProperty("nativeHeight", nativeHeight);
            o.addProperty("path", target.toAbsolutePath().toString());
            o.addProperty("entities", 1);
            o.addProperty("overwritten", overwritten);
            o.addProperty("generatedAt", System.currentTimeMillis());
            return o;
        } catch (Throwable t) {
            String msg = t.getClass().getSimpleName() + (t.getMessage() == null ? "" : ": " + t.getMessage());
            return xaeroFailure(msg);
        }
    }

    private static JsonObject xaeroFailure(String reason) {
        JsonObject o = new JsonObject();
        o.addProperty("ok", false);
        o.addProperty("error", "xaero_export_failed");
        o.addProperty("reason", reason);
        return o;
    }

    /** `query_xaero_map {a,mode,y?}`. Runs on the client thread via Tools.sync. */
    public static JsonObject generate(JsonObject args) {
        JsonObject status = status();
        Minecraft mc = Minecraft.getInstance();
        LocalPlayer player = mc.player;
        ClientLevel level = mc.level;
        if (player == null || level == null) {
            throw Errors.notLoaded("the player is not in a world");
        }
        int chunks = MathUtil.clamp(Json.i(args, "a", 8), 1, 16);
        int blocks = chunks * 16;
        String mode = Json.str(args, "mode", "Full");
        if (mode == null || mode.isBlank()) mode = "Full";
        if (!mode.equals("Full") && !mode.equals("Layered") && !mode.equals("Non")) {
            throw new Errors.BridgeException(Errors.INTERNAL, "mode must be Full, Layered or Non");
        }
        Integer layerY = null;
        if (mode.equals("Layered")) {
            if (!args.has("y")) {
                throw new Errors.BridgeException(Errors.INTERNAL, "y is required for mode=Layered");
            }
            layerY = Json.i(args, "y", player.blockPosition().getY());
        }
        BlockPos center = player.blockPosition();
        String xaeroFallback = null;
        if (!"Layered".equals(mode)) {
            JsonObject xaero = tryXaeroExport(level, chunks, center, mode);
            if (xaero != null && xaero.has("ok") && xaero.get("ok").getAsBoolean()) return xaero;
            if (xaero != null && xaero.has("reason")) xaeroFallback = xaero.get("reason").getAsString();
        } else {
            xaeroFallback = "layered_uses_custom";
        }
        int originX = center.getX() - blocks / 2;
        int originZ = center.getZ() - blocks / 2;
        int size = blocks * PX;
        NativeImageBridge image = new NativeImageBridge(size, size);
        Map<String, Integer> entityTypes = new LinkedHashMap<>();
        int entities = 0;
        try {
            // Precompute one-block padded surface heights for hillshade. The border lets every
            // rendered block compare against its four neighbours without extra heightmap lookups.
            int side = blocks + 2;
            int[] heights = new int[side * side];
            int minHeight = Integer.MAX_VALUE;
            int maxHeight = Integer.MIN_VALUE;
            for (int dz = -1; dz <= blocks; dz++) {
                for (int dx = -1; dx <= blocks; dx++) {
                    int h = surfaceY(level, originX + dx, originZ + dz);
                    heights[(dz + 1) * side + (dx + 1)] = h;
                    minHeight = Math.min(minHeight, h);
                    maxHeight = Math.max(maxHeight, h);
                }
            }
            for (int dz = 0; dz < blocks; dz++) {
                for (int dx = 0; dx < blocks; dx++) {
                    int wx = originX + dx;
                    int wz = originZ + dz;
                    int ix = dx + 1;
                    int iz = dz + 1;
                    int surface = heights[iz * side + ix];
                    int height = layerY != null ? layerY : surface;
                    BlockState state = level.getBlockState(new BlockPos(wx, height, wz));
                    int rgb = mapColor(level, new BlockPos(wx, height, wz), state);
                    if (state.isAir()) rgb = 0x101418;
                    double shade = reliefShade(heights, side, ix, iz, surface, minHeight, maxHeight);
                    int r = clampChannel(((rgb >> 16) & 0xFF) * shade);
                    int g = clampChannel(((rgb >> 8) & 0xFF) * shade);
                    int b = clampChannel((rgb & 0xFF) * shade);
                    image.fillBlock(dx * PX, dz * PX, 0xFF000000 | (r << 16) | (g << 8) | b);
                }
            }
            // Isolines every CONTOUR_STEP blocks. Draw them on block boundaries, and pick a
            // light/dark ink per pixel so the line stays visible over grass, stone and water.
            for (int dz = 0; dz < blocks; dz++) {
                for (int dx = 0; dx < blocks; dx++) {
                    int ix = dx + 1;
                    int iz = dz + 1;
                    int h = heights[iz * side + ix];
                    int east = heights[iz * side + ix + 1];
                    if (Math.floorDiv(h, CONTOUR_STEP) != Math.floorDiv(east, CONTOUR_STEP)) {
                        image.contourVertical((dx + 1) * PX - 2, dz * PX, PX);
                    }
                    int south = heights[(iz + 1) * side + ix];
                    if (Math.floorDiv(h, CONTOUR_STEP) != Math.floorDiv(south, CONTOUR_STEP)) {
                        image.contourHorizontal((dz + 1) * PX - 2, dx * PX, PX);
                    }
                }
            }
            AABB box = new AABB(originX - 1, level.getMinBuildHeight(), originZ - 1,
                    originX + blocks + 1, level.getMaxBuildHeight(), originZ + blocks + 1);
            for (Entity e : level.getEntities(player, box, e -> e != player)) {
                double x = e.getX();
                double z = e.getZ();
                int px = (int) Math.floor((x - originX) * PX);
                int pz = (int) Math.floor((z - originZ) * PX);
                if (px < 0 || pz < 0 || px >= size || pz >= size) continue;
                String type = BuiltInRegistries.ENTITY_TYPE.getKey(e.getType()).toString();
                entityTypes.merge(type, 1, Integer::sum);
                entities++;
                int color = entityColor(type);
                image.marker(px, pz, color);
            }
            // The map is player-centred; mark the player explicitly (Xaero's entity layer is optional).
            int centerPx = size / 2;
            image.marker(centerPx, centerPx, 0xFF4FC3F7);
            entityTypes.merge("minecraft:player", 1, Integer::sum);
            entities++;
            Path dir = Minecraft.getInstance().gameDirectory.toPath().resolve("zff_map");
            Path file = dir.resolve(MAP_FILE);
            boolean overwritten = Files.exists(file);
            Files.createDirectories(dir);
            image.write(file);
            JsonObject o = status.deepCopy();
            o.addProperty("ok", true);
            o.addProperty("mode", mode);
            o.addProperty("a", chunks);
            o.addProperty("chunks", chunks);
            o.addProperty("blocks", blocks);
            if (layerY != null) o.addProperty("y", layerY);
            o.add("center", Json.intArray(center.getX(), center.getY(), center.getZ()));
            o.addProperty("width", size);
            o.addProperty("height", size);
            o.addProperty("path", file.toAbsolutePath().toString());
            o.addProperty("entities", entities);
            o.addProperty("minHeight", minHeight);
            o.addProperty("maxHeight", maxHeight);
            o.addProperty("hillshade", true);
            o.addProperty("contours", true);
            o.addProperty("contourStep", CONTOUR_STEP);
            JsonObject types = new JsonObject();
            for (Map.Entry<String, Integer> e : entityTypes.entrySet()) types.addProperty(e.getKey(), e.getValue());
            o.add("entityTypes", types);
            o.addProperty("overwritten", overwritten);
            o.addProperty("generatedAt", System.currentTimeMillis());
            o.addProperty("source", "bridge_surface_scan");
            o.addProperty("engine", "bridge_surface_scan");
            if (xaeroFallback != null) o.addProperty("xaeroFallback", xaeroFallback);
            return o;
        } catch (Throwable t) {
            throw Errors.internal("query_xaero_map failed: " + t, t);
        }
    }

    private static int surfaceY(ClientLevel level, int x, int z) {
        try {
            return level.getHeight(Heightmap.Types.WORLD_SURFACE, x, z) - 1;
        } catch (Throwable ignored) {
            int y = level.getMaxBuildHeight() - 1;
            while (y > level.getMinBuildHeight() && level.getBlockState(new BlockPos(x, y, z)).isAir()) y--;
            return y;
        }
    }

    /**
     * Xaero-style hillshade: light from the north-west, brighter high ground and local relief.
     * The result is clamped so caves/black blocks remain readable instead of turning into flat noise.
     */
    private static double reliefShade(int[] heights, int side, int ix, int iz, int height, int min, int max) {
        int left = heights[iz * side + ix - 1];
        int right = heights[iz * side + ix + 1];
        int up = heights[(iz - 1) * side + ix];
        int down = heights[(iz + 1) * side + ix];
        double dx = right - left;
        double dz = down - up;
        double shade = 1.0 - dx * 0.050 - dz * 0.030;
        if (max > min) {
            shade *= 0.75 + 0.25 * ((height - min) / (double) (max - min));
        }
        double avg = (left + right + up + down) / 4.0;
        if (height > avg) {
            shade += Math.min(0.16, (height - avg) * 0.040);
        } else if (height < avg) {
            shade -= Math.min(0.16, (avg - height) * 0.040);
        }
        return Math.max(0.48, Math.min(1.30, shade));
    }

    private static int clampChannel(double value) {
        return (int) Math.max(0, Math.min(255, Math.round(value)));
    }

    private static int mapColor(ClientLevel level, BlockPos pos, BlockState state) {
        try {
            MapColor color = state.getMapColor(level, pos);
            if (color != null && color.col != 0) return color.col & 0xFFFFFF;
        } catch (Throwable ignored) {
            // fall through to a stable per-block hash color
        }
        String id = BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString();
        int h = id.hashCode();
        return ((h >> 16) & 0x7F) + 64 << 16 | ((h >> 8) & 0x7F) + 64 << 8 | (h & 0x7F) + 64;
    }

    private static int entityColor(String type) {
        if (type.contains("item")) return 0xFFFFD54F;
        if (type.contains("arrow") || type.contains("projectile")) return 0xFFFFFFFF;
        if (type.contains("player")) return 0xFF4FC3F7;
        if (type.contains("zombie") || type.contains("skeleton") || type.contains("creeper")
                || type.contains("spider") || type.contains("witch") || type.contains("pillager")) return 0xFFEF5350;
        if (type.contains("boat") || type.contains("minecart")) return 0xFFBA68C8;
        return 0xFF66BB6A;
    }

    /**
     * Minimal NativeImage wrapper so this class has one place to adapt if Minecraft changes the
     * pixel API. PNG is written through javax.imageio to keep the output deterministic.
     */
    private static final class NativeImageBridge {
        private final int width;
        private final int height;
        private final BufferedImage image;

        NativeImageBridge(int width, int height) {
            this.width = width;
            this.height = height;
            this.image = new BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB);
        }

        void fillBlock(int x0, int y0, int argb) {
            for (int y = y0; y < Math.min(height, y0 + PX); y++) {
                for (int x = x0; x < Math.min(width, x0 + PX); x++) {
                    image.setRGB(x, y, argb);
                }
            }
        }

        void marker(int x, int y, int argb) {
            for (int dy = -2; dy <= 2; dy++) {
                for (int dx = -2; dx <= 2; dx++) {
                    if (dx * dx + dy * dy > 5) continue;
                    int px = x + dx;
                    int py = y + dy;
                    if (px < 0 || py < 0 || px >= width || py >= height) continue;
                    image.setRGB(px, py, argb);
                }
            }
        }

        void contourVertical(int x, int y0, int length) {
            for (int y = y0; y < Math.min(height, y0 + length); y++) {
                for (int dx = 0; dx < 2; dx++) contourPixel(x + dx, y);
            }
        }

        void contourHorizontal(int y, int x0, int length) {
            for (int x = x0; x < Math.min(width, x0 + length); x++) {
                for (int dy = 0; dy < 2; dy++) contourPixel(x, y + dy);
            }
        }

        /** Use dark ink on light terrain and light ink on dark terrain. */
        private void contourPixel(int x, int y) {
            if (x < 0 || y < 0 || x >= width || y >= height) return;
            int dst = image.getRGB(x, y);
            int dr = (dst >> 16) & 0xFF;
            int dg = (dst >> 8) & 0xFF;
            int db = dst & 0xFF;
            int lum = (dr * 299 + dg * 587 + db * 114) / 1000;
            int ink = lum > 130 ? 0x66000000 : 0x66FFFFFF;
            int a = (ink >>> 24) & 0xFF;
            int ir = (ink >> 16) & 0xFF;
            int ig = (ink >> 8) & 0xFF;
            int ib = ink & 0xFF;
            int r = (ir * a + dr * (255 - a)) / 255;
            int g = (ig * a + dg * (255 - a)) / 255;
            int b = (ib * a + db * (255 - a)) / 255;
            image.setRGB(x, y, 0xFF000000 | (r << 16) | (g << 8) | b);
        }

        void write(Path file) throws Exception {
            ImageIO.write(image, "png", file.toFile());
        }
    }
}
