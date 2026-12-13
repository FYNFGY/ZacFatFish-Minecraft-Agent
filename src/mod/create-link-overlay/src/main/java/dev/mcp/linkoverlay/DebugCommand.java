package dev.mcp.linkoverlay;

import com.mojang.brigadier.arguments.IntegerArgumentType;
import net.minecraft.commands.Commands;
import net.minecraft.network.chat.Component;
import net.neoforged.neoforge.client.event.RegisterClientCommandsEvent;

/** Client-side command: /create_debuger itempath simulating_time set 30 */
public final class DebugCommand {
    private DebugCommand() {
    }

    public static void register(RegisterClientCommandsEvent event) {
        event.getDispatcher().register(Commands.literal("create_debuger")
                .then(Commands.literal("itempath")
                        .then(Commands.literal("simulating_time")
                                .then(Commands.literal("set")
                                        .then(Commands.argument("seconds", IntegerArgumentType.integer(1, 600))
                                                .executes(context -> {
                                                    int seconds = IntegerArgumentType.getInteger(context, "seconds");
                                                    ItemPathOverlay.setSimulationSeconds(seconds);
                                                    context.getSource().sendSuccess(() -> Component.literal(
                                                            "create: debuger item path simulation time = "
                                                                    + ItemPathOverlay.simulationSeconds() + "s"), false);
                                                    return 1;
                                                })))
                                .then(Commands.literal("get")
                                        .executes(context -> {
                                            context.getSource().sendSuccess(() -> Component.literal(
                                                    "create: debuger item path simulation time = "
                                                            + ItemPathOverlay.simulationSeconds() + "s"), false);
                                            return 1;
                                        })))));
    }
}
