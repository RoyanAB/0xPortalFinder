# End gateway finder

[Reference demo by 0x53ee71ebe11e](https://www.youtube.com/watch?v=MnofuX_1ibE)

This is a readable behavioral port of the Minecraft 1.12 End gateway finder.
The browser implementation no longer depends on the original Emscripten
modules, packed worker protocol, or WebGL renderer.

The tool is used to find portal-seed chunks and schedule flying machines that
load and unload chunks in a controlled order. It calculates map candidates,
priority zero chunks, route reachability, and valid 900-gametick start times;
it does not simulate the Minecraft server, chunk saving, or redstone hardware.

## Run it

```sh
make site
python3 -m http.server --directory dist 8000
```

Then open <http://localhost:8000/>. The worker and core must be served over
HTTP; opening `index.html` directly will not work because browsers restrict
worker loading from `file:` URLs.

The Nix flake provides the reproducible build and development environment:

```sh
nix build
python3 -m http.server --directory result 8000

nix develop
make site
```

`make site` needs only `make` and a static-file server. The Nix development
shell also supplies Node.js for tests and Emscripten/WABT/Binaryen for the
optional native compilation check:

```sh
make emscripten
```

That command writes generated JavaScript/WASM artifacts only under the ignored
`.emscripten-build/` directory.

## Source layout

- `portal-core.js` — Java Random, 1.12 simplex/island noise, gateway placement,
  area scanning, terrain-view generation, and the worker's RGBA reachability
  overlay. Red overlay chunks are priority zero chunks.
- `portal-route.js` — exact high-level reconstruction of the native
  hash-aligned flying-machine traversal and 900-gametick availability bitmap.
- `portal-scheduler.js` — readable timing grammar and the recovered
  schedule/trace formatter for trigger, protection, and flying-machine events.
- `portal-worker.js` — structured worker API for gateway searches and complete
  terrain/reachability tiles.
- `portal-finder-ui.js` — editable Canvas 2D tiled renderer, pan/zoom controls,
  markers, and console commands.
- `native/end-terrain.c` and `.h` — independently testable high-level C
  implementation of the same gateway and terrain rules.
- `native/EndGatewayReference.java` — focused Java reference extract.
- `tests/test_end_terrain.c` — C fixtures recovered from the original WASM.

Generated Emscripten and wasm2c artifacts are intentionally not part of the
source tree. The site is rebuilt from the readable JavaScript sources above.

## Commands

The readable UI supports the original console command names and the recovered
default flying-machine schedule behavior:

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

The recovered timing grammar is:

```text
trigger <name> <linear-offset> [delay <duration> | protect <duration> |
  fm <linear-offset> <duration>]...
```

`target x z` prints the repeating 900-gametick good/bad windows. Supplying a
start tick prints the events at that offset; appending `details` adds protection
and flying-machine lifecycle lines, matching the original command adapter.

Mouse dragging pans the map. Wheel zoom exposes the original eight discrete
levels. The UI calls them levels 1 through 8; internally they use 128 through
1 pixels per chunk, respectively.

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

## Scope

The scheduler models the linear flying-machine routes represented by the
original commands. It does not model the physical redstone, minecart,
chunk-savestate, or portal-loading hardware shown in the reference video.
Custom machines with more complicated movement patterns require an extension
to the route model.
