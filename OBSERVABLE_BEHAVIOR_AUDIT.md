<ai>
# Observable behavior audit

The original compiled site is preserved in Git commit
`3c61d66e596408f8948128fc957594f231b5463e`; the lifted WebAssembly reference
is in commit `1fccbf1`. The readable implementation is checked against values
captured from those Emscripten modules and against the command grammar
recovered from their lifted WebAssembly. Run the complete local check with:

```sh
make verify-observable
```

## Verified behavior

| Area | Evidence | Status |
| --- | --- | --- |
| Java random, simplex noise, End-island predicate, and gateway rolls | Numeric fixtures shared by the readable JavaScript and C implementations | Verified |
| Terrain masks | SHA-256 comparison of complete 200x200 RGB textures captured from the original worker, across several seeds and positive/negative map regions | Verified |
| Gateway search | Exact original candidate fields and scan order for a 200x200 seed-0 window | Verified |
| Reachability overlay | Original full-texture hashes for default, hash-routed, and protected-route cases, plus FM crossing availability tests; red marks priority zero chunks | Verified |
| Worker behavior | Search/view messages, terrain and reachability payloads, candidate fixture, invalid dimensions, and ignored unknown messages | Verified for the readable protocol |
| Gateway plotting | Selectable label text, zoom-dependent detail, northwest chunk-border anchor, and the yellow 16x16 population area at the chunk's +8/+8 offset | Verified structurally |
| Grid and navigation | Eight zoom levels, cursor-centered wheel zoom, immediate drag redraw, fixed grid colors and tiers, every major-line label, edge labels, draw order, and world-border shading | Verified structurally |
| Console basics | Startup text plus `seed`, `tp`, `start`, `target`, `timings`, `boop`, `clear`, unknown-command, arity, relative-coordinate, overflow, and error transcripts | Verified against captured output and the original parser |
| Timing protections | Linear trigger offsets, cumulative delays, 900-tick windows, protection traces, and packed readable routes | Verified |
| Flying-machine scheduler | Original-WASM oracle transcripts for both axes and directions, multiple hash alignments, entry/exit coordinates, warnings, constant-offset behavior, no-valid-schedule behavior, and exact good/bad windows | Verified |

“Verified structurally” means the tests inspect the rendered geometry, DOM
labels, colors, ordering, and interaction state using a deterministic Canvas
test double. The renderer is intentionally Canvas 2D rather than the original
handwritten WebGL renderer, so browser anti-aliasing, glyph rasterization, and
individual edge pixels are not required to match.

## Known limits and intentional differences

- The readable worker uses structured messages rather than the original packed
  Emscripten memory protocol. Its user-visible terrain, gateway, and tested
  reachability outputs are the compatibility boundary.
- The tool models portal-seed selection and linear flying-machine timing. It
  does not simulate Minecraft chunk unloading, chunk savestates, redstone,
  minecarts, portal loading, or the custom faster machine described in the
  reference video.
- A live original-versus-readable browser screenshot comparison is not part of
  the local suite. Pixel-perfect rendering is out of scope; plotted map
  features and interactions are covered by semantic tests instead.
- Rendering and worker completion timing can differ. The UI preserves the old
  terrain while loading and redraws during dragging so these differences do
  not alter the plotted result.

## Audit notes

- Generated Emscripten artifacts are not trusted source inputs. The browser is
  built from the readable JavaScript files; `make emscripten` independently
  demonstrates that the high-level C reconstruction still compiles.
- No progress counters or per-candidate search dumps are emitted by the UI.
- The yellow terrain is painted before the real chunk grid. The +8 population
  offset never creates an accidental half-chunk grid line.

</ai>
