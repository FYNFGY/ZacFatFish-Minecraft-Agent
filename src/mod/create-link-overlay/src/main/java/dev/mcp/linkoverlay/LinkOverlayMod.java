package dev.mcp.linkoverlay;

import net.neoforged.api.distmarker.Dist;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.fml.ModContainer;
import net.neoforged.fml.common.Mod;
import net.neoforged.fml.loading.FMLEnvironment;

/**
 * Create Link Overlay: a client-only Create addon for debugging Redstone Link networks.
 */
@Mod(LinkOverlayMod.MODID)
public final class LinkOverlayMod {
    public static final String MODID = "create_link_overlay";

    public LinkOverlayMod(IEventBus modBus, ModContainer modContainer) {
        if (FMLEnvironment.dist == Dist.CLIENT) {
            LinkOverlayClient.init(modBus);
        }
    }
}
