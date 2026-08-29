<ai>
# Build

The current site is a static JavaScript application. It does not require
Emscripten: `make site` copies the readable HTML, CSS, core, worker, and UI
source into `dist/`.

The development shell nevertheless includes Emscripten, WABT, and Binaryen so
the readable native reconstruction can be compiled independently:

```sh
nix develop
make emscripten
```

This writes `end-terrain.js` and its generated `.wasm` beside it in the
ignored `.emscripten-build/` directory. The generated module is an optional
check of the readable C ABI; the runnable site uses the readable JavaScript
implementation.

The C terrain implementation is checked separately with `make native-test`
and `make decompiled-check`. The original generated Emscripten and wasm2c
artifacts are historical reverse-engineering inputs preserved in Git history
only; they are not needed to build or run the readable site and are not
committed. The readable worker
reproduces the original packed worker's visible RGB and default RGBA tile
outputs without depending on generated glue.

</ai>
