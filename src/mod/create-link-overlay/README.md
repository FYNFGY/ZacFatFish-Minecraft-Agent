# Create: Debuger

A **client-only** Create diagnostics addon for the *假期增援计划* pack
(Minecraft 1.21.1 / NeoForge 21.1.228 / Create 6.0.10).

Key: `=` by default. The key is also the cancel gesture.

## Redstone Link network

Aim at a **Redstone Link** (`create:redstone_link`, 无线红石信号终端) and press the key.

- Same-channel links in the **entire simulation distance** are outlined.
- Receiver/idle: green; transmitter/idle: red.
- Receiver with a live network input: **yellow**.
- Transmitter with a live redstone input: **purple**.
- Signal state is cached at first display and refreshed while the overlay is open.
- A line is drawn from the selected link to each other link; the line takes the other
  endpoint's current colour.
- Outlines and lines use a no-depth render type, so they are visible through walls.
- Choose another channel to replace the display; press the key while not aimed at a
  terminal to clear it.

## Stress network

Aim at a kinetic shaft and press the key.

- The whole network is drawn as a **blue thick connection tree** (no filled blocks).
- Providers get green dots and green `+N SU` labels.
- Consumers get **yellow dots** and red `-N SU` labels.
- Values use the network's actual stress/capacity maps, so an overstressed network still
  reports both the source capacity and the load.
- Aim at a **Stressometer** and press the key to clear the stress display.
- Labels use `SEE_THROUGH` text rendering.

## Item path simulation

Aim at a container such as a chest or Item Vault and press the key.

- A hypothetical item is traced through adjacent item-handler blocks.
- Funnels (andesite/brass), chutes, belts, fans and water streams are treated as transport
  nodes; filters are assumed to accept the item.
- Yellow lines show the path; blue dots mark visited handlers.
- The graph is revealed over the configured simulation time (default 30 s).
- Press the key on the same container again to toggle the display off.

Command:

```text
/create_debuger itempath simulating_time set 30
/create_debuger itempath simulating_time get
```

The unit is seconds, range 1–600.

## Aeronautics / Sable

For links on a Sable sub-level, the scan uses the sub-level's block entities and the
renderer applies the sub-level render pose, so the boxes and connection lines follow a
moving structure.

## Build

```text
cd src/mod/create-link-overlay
gradlew.bat jar
```

Compile-only jars in `libs/`:

- `create-1.21.1-6.0.10.jar`
- `ponder-neoforge-1.0.82+mc1.21.1.jar`
- `sable-neoforge-1.21.1-2.0.3.jar`
- `sable-companion-common-1.21.1-1.6.0.jar`

They are not embedded in the output jar.

Output: `build/libs/create_debuger-1.0.0.jar`.

Install into the target instance's `mods/` directory and restart Minecraft.
