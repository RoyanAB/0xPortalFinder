.PHONY: site full-site emscripten decompiled-check native-test js-test verify-observable clean

EMCC ?= emcc
EMSCRIPTEN_BUILD ?= .emscripten-build

EMSCRIPTEN_EXPORTS = '["_end_random_seed","_end_random_next_int","_end_noise_seed","_end_world_noise_seed","_end_simplex_noise","_end_island_noise","_end_is_outer_island","_end_island_height_at_least_40","_end_gateway_roll"]'

site:
	rm -rf dist
	mkdir -p dist
	cp README.md index.html style.css portal-route.js portal-gateway.js portal-core.js portal-scheduler.js portal-worker.js portal-finder-ui.js dist/

full-site: site

# The browser site uses the readable JavaScript port directly. This optional
# target still proves that the maintainable C reconstruction can be compiled
# to WebAssembly with the pinned toolchain.
emscripten:
	mkdir -p $(EMSCRIPTEN_BUILD)
	$(EMCC) -O2 --no-entry native/end-terrain.c -o $(EMSCRIPTEN_BUILD)/end-terrain.js \
		-s MODULARIZE=1 -s EXPORT_NAME=EndTerrainModule \
		-s EXPORTED_RUNTIME_METHODS='["ccall","cwrap"]' \
		-s EXPORTED_FUNCTIONS=$(EMSCRIPTEN_EXPORTS) -s ENVIRONMENT=web

decompiled-check:
	$(CC) -std=c99 -Wall -Wextra -pedantic -fsyntax-only native/end-terrain.c

native-test:
	cc -std=c99 -Wall -Wextra -pedantic -O2 tests/test_end_terrain.c native/end-terrain.c -lm -o /tmp/end-terrain-test
	/tmp/end-terrain-test

js-test:
	node tests/test_portal_gateway.js
	node tests/test_portal_core.js
	node tests/test_portal_scheduler.js
	node tests/test_portal_worker.js
	node tests/test_portal_ui.js

verify-observable: js-test native-test decompiled-check site

clean:
	rm -rf dist
