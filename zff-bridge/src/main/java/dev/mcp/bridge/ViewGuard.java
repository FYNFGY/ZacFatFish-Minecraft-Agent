package dev.mcp.bridge;

import net.minecraft.client.Minecraft;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.network.protocol.game.ServerboundMovePlayerPacket;

/**
 * Keeps the AI player's idle head/camera level. Combat/scanning may deliberately pitch down, but
 * once no job is running the character should not stay hunched over.
 */
public final class ViewGuard {
    private ViewGuard() {
    }

    public static void tick(LocalPlayer player, Jobs jobs) {
        // Disabled on purpose: this guard used to force pitch back to 0 when no job was active,
        // which conflicts with ballistic aim and with any external/fixed view. The combat job (or
        // the caller) owns the camera now; there is no forced view reset.
    }
}
