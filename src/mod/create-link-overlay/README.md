# Create Link Overlay

A small **client-only** Create addon for the *假期增援计划* modpack (Minecraft 1.21.1 / NeoForge 21.1.228 / Create 6.0.10).

## What it does

Aim the crosshair at a Create **Redstone Link** (`create:redstone_link`, Chinese: 无线红石信号终端) and press the configured key (default: `=`).

The addon scans a 32×32×32 area around the aimed link and outlines every link with the same frequency:

- **Green** — receiver / input side (`RECEIVER=true`)
- **Red** — transmitter / output side (`RECEIVER=false`)

The outlines use a custom no-depth-test line render type, so they are visible through walls and solid blocks. The line width is 3× the normal debug-line width.

## Controls

The key is registered as:

```text
key.create_link_overlay.scan
```

Default key: `=`.

You can change it in **Options → Controls → Key Binds**, category:

```text
机械动力：红石终端辅助
```

## Build

```text
cd src/mod/create-link-overlay
gradlew.bat jar
```

The build uses these local compile-only jars:

```text
libs/create-1.21.1-6.0.10.jar
libs/ponder-neoforge-1.0.82+mc1.21.1.jar
```

They are not embedded in the output jar; the pack supplies Create/Ponder at runtime.

Output:

```text
build/libs/create_link_overlay-1.0.0.jar
```

## Install

Copy the output jar into the target instance's `mods/` directory. For the test pack:

```text
...\.minecraft\versions\假期增援计划（人类用户）\mods\
```

Restart Minecraft after installing.

## Notes

- The frequency key is read from Create's `LinkBehaviour` via reflection so the addon does not need a compile-time Catnip dependency.
- Only links whose chunks are loaded can be scanned.
- Receiver/transmitter mapping follows Create's `RedstoneLinkBlock.RECEIVER` property. If the visual mapping is inverted for a specific Create version, adjust the two colors in `LinkOverlayRenderer`.
