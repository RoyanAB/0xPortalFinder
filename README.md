# 1.12 End gateway finder

[Gateway Portal Search Tool and Updates (0x53ee71ebe11e)](https://www.youtube.com/watch?v=gZiHaUDi-Mk)

[Reference demo by 0x53ee71ebe11e](https://www.youtube.com/watch?v=MnofuX_1ibE)

The source code is based off of `0x53e71eebe11e`'s original code, previously hosted at
https://end.of.pony.wtf/portal-finder.html but no longer available.

## Decompilation

Decompiled from wasm and minified js by AI in
`<Readable decompilation and verification preserving original behavior (ai)>`,
and (hopefully) preserving the original behavior.

This browser implementation only uses HTML, CSS, and JS, and no longer depends on
the original Emscripten modules, packed worker protocol, or WebGL renderer.

## Overview

This 1.12 end gateway map shows the locations of outer island end gateways (`end_gateway_return`),
and has a calculator for scheduling flying machines for manipulating them
(now superseded by chunk savestating).

## Gateway Calculations

Based off of `TheEndChunkGenerator.java`.
- `TheEndChunkGenerator` only advances random in `getChunk` (chunk generation) and `populateChunk`.
  This calculation assumes that a chunk is **generated and then immediately populated, with no
  other chunks generated or populated in-between** for consistency. (RNG manipulation is possible).
- By default, the map only checks chunks with `chorusFlowerCount == 0`, so chorus fruit placement RNG
  does not affect the calculation. There is an option to model blocking chorus attempts.
- The **seed-specific** yellow areas represent chunks *population areas* (offset +8 +8) with
  `islandNoise > 40.0F`, and they are the only areas where end gateways can be placed.
  - Original C used `>= 40.0F`, this is slightly wrong.

## Options
- `show only gateways that can generate on this seed`: disabling ignores the seed-specific
  `chunkDistanceSquared > 4096L && islandNoise > 40.0F` filter that gateways require to spawn.
- `show chunk-relative placement coordinates`: off by default. When off, show absolute block X/Z
  coordinates for gateway placement and blocked chorus attempts. Enabling it shows gateway coordinates
  and chorus placements relative to the chunk it is **placed in**.
- `show gateways that place in the populating chunk (NW)`: off by default. Enable it to show gateways
  that place within the populating chunk (NW), which needs to be savestated (no redstone can go there).
  Blocked chorus candidates are also hidden when any attempted flower is in that NW chunk.
- `allow gateways when chorus flowers are blocked`: includes candidates with a nonzero `chorusFlowerCount`
  when the attempted flower positions are blocked with non-endstone at the highest block. Only the
  flower X/Z placement advancements are used, and those attempted positions are shown in detailed labels.
- `show distance to closest gateway`: draws lines from center to closest gateways in Euclidean (L2 norm)
  and Manhattan (L1 norm) distances.

## Commands

The UI supports the original console commands and the default flying-machine schedule behavior:

```text
seed <numerical-seed>
tp [block/chunk] [~]{x} [~]{z}
start <chunk-x|~> <chunk-z|~> <hashset-size>
target <chunk-x> <chunk-z> [gametick-offset ['details']]
timings [TRIGGER]...
boop
clear
```

`start` sets the flying-machine origin and hashmap size used by the map;
`target` then reports whether the configured route can reach a target portal
seed chunk. The hashmap size controls which priority zero chunks are shown and
how far the route can reach.

The timing grammar is:

```text
trigger <name> <linear-offset> [delay <duration> | protect <duration> |
  fm <linear-offset> <duration>]...
```

`target x z` prints the repeating 900-gametick good/bad windows. Supplying a
start tick prints the events at that offset; appending `details` adds protection
and flying-machine lifecycle lines, matching the original command adapter.

Mouse dragging pans the map. Scrollwheel zoom has 8 levels, with 128 through 1 pixels per chunk.

## Run it

```sh
make site
python3 -m http.server --directory dist 8000 # or any other static web server
```

Then open <http://localhost:8000/>. The worker and core must be served over
HTTP; opening `index.html` directly will not work because browsers restrict
worker loading from `file:` URLs.

The Nix flake provides Node.js for tests and Emscripten/WABT/Binaryen for the decompilation checks:

```sh
nix build
python3 -m http.server --directory result 8000

nix develop
make site
```

```sh
make emscripten
```

Generated Emscripten and wasm2c artifacts are intentionally not part of the
source tree. The site is rebuilt from the readable JavaScript sources above.

## Source layout

- `portal-gateway.js` — Java `Random`, 1.12 simplex/island noise, gateway
  placement, area scanning, and End island masks.
- `portal-core.js` — terrain-view generation, worker's RGBA reachability overlay.
  Red overlay chunks are priority zero chunks.
- `portal-route.js` — exact high-level reconstruction of the native
  hash-aligned flying-machine traversal and 900-gametick availability bitmap.
- `portal-scheduler.js` — readable timing grammar and the recovered
  schedule/trace formatter for trigger, protection, and flying-machine events.
- `portal-worker.js` — structured worker API for gateway searches and complete
  terrain/reachability tiles.
- `portal-finder-ui.js` — editable Canvas 2D tiled renderer, pan/zoom controls,
  markers, and console commands.

- `native/end-terrain.c` and `.h` — decompiled C implementation of the Java gateway and terrain calculations.
- `native/EndGatewayReference.java` — relevant Java code for end gateway generation.
- `tests/test_end_terrain.c` — C fixtures recovered from the original WASM.

## Checks

```sh
make verify-observable
make emscripten
```

`make verify-observable` is the normal pre-commit check. It exercises the C
and JavaScript implementations, the worker protocol, command transcripts,
and renderer geometry before rebuilding `dist/`. See
`OBSERVABLE_BEHAVIOR_AUDIT.md` for the oracle provenance and known limits.

`make emscripten` is an independent native ABI check; it is not required to
run the browser site.
