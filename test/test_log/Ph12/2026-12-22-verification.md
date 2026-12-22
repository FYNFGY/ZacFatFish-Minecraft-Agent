# 2026-12-22 — Ph12 Verification Evidence

- Phase: `Ph12`
- Task: repository layout migration and path cleanup
- Scope: Node test suites, docs contract and release build. No live Minecraft
  gameplay check was run in this phase.

## Local environment

- OS: Windows
- Node: `v22.19.0`
- npm: `11.13.0`
- JDK (available locally): `D:\java\jdk-21_windows-x64_bin\jdk-21.0.8`
- Source root after migration:
  `D:\mc\ZFF MC Agent Development\development\src`
- Node dependencies: copied from local `D:\mc\zff-tools\node_modules` (the old
  repository copy was then removed as a duplicate); `node_modules` is ignored.

## Test suites

Command:

```powershell
cd "D:\mc\ZFF MC Agent Development\development\src"
node test/run-all.mjs
```

Result:

```text
39/39 suites passed
```

Evidence:

- [2026-12-22-test-run.log](2026-12-22-test-run.log)
- [native-evidence/](native-evidence/)
- [2026-12-22-test-run-before-fix.log](2026-12-22-test-run-before-fix.log)
  (first run after the move; shows the path/stale-assertion failures that were
  corrected)

Stale assertions corrected while verifying the current source contract:

- `m0-cli-smoke.mjs`: tool count 135 → 129; manual section lookup changed from
  numeric `3` to the current section id `下矿/远征准备`.
- `m0-windows-smoke.mjs`: tool count 135 → 129.
- `zff-api.mjs`: asynchronous HTTP response wait 120 ms → 1500 ms.

## Docs contract

Command:

```powershell
node scripts/check-docs.mjs
```

Result:

```text
docs check: 56/56 passed
```

Evidence: [doc-check.json](doc-check.json)

## Release build

Command:

```powershell
node scripts/build-release.mjs
```

Result:

```text
plugin: 426 files -> zff-mc-plugin.zip
client zip: 234 files -> zff-client.zip
manifest: 129 primitives + 11 root tools
```

Release `SHA256SUMS.txt` values:

```text
d22398e539af4bd61f776c8ac90988a70e9455d6b3bc8f238ea3c94b486794c8  ZFF Bridge.jar
169d25efaf3f69fe64df2f1904e3608b487200fc6ae81b7fcf4e01bbeeed5f9d  zff-mc-plugin.zip
ec6d339574831cf6535f4d2643b530de466da0f200fa08595038eb2d284f173d  zff-client.zip
```

Evidence: [2026-12-22-release-build-output.txt](2026-12-22-release-build-output.txt)

## Manual / live checks

No live Minecraft or DSH host check was run by this phase. The manual behavior of
the client, Bridge and plugin remains owned by their existing test plans and was
not re-certified by the repository move.
