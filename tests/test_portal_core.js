const assert = require("assert");
const crypto = require("crypto");

require("../portal-core.js");
require("../portal-scheduler.js");
const { EndNoise, gatewayRoll, scan, renderView, pathAvailable, reachableColor } = globalThis.PortalCore;

assert.deepStrictEqual(gatewayRoll(-1998, -247), {
  x: -1998, z: -247, localX: 7, height: 4, localZ: 2, quadrant: 3,
});

const noise = new EndNoise(0n);
assert.strictEqual(noise.simplex(-33, 1), -0.41623380476152794);
assert.strictEqual(noise.simplex(100, 100), 0.8199962338036934);
assert.strictEqual(noise.hasIslandHeight40(0, 0), false);
assert.strictEqual(noise.hasIslandHeight40(-510, -512), true);

const view = renderView(0n, -1998, -247, 1, 1, 1);
assert.deepStrictEqual(view.candidates, [gatewayRoll(-1998, -247)]);
assert.strictEqual(view.terrain.length, 1);
assert.strictEqual(view.terrain[0], 1);
assert.deepStrictEqual(scan(0n, -1998, -247, 1, 1), view.candidates);

/* Exact candidate order and fields from the original seed-0 browser output
 * for the complete [-200,0) x [-200,0) chunk window. */
assert.deepStrictEqual(scan(0n, -200, -200, 200, 200), [
  { x: -150, z: -174, localX: 10, height: 7, localZ: 7, quadrant: 2 },
  { x: -40, z: -168, localX: 0, height: 8, localZ: 9, quadrant: 1 },
  { x: -63, z: -167, localX: 15, height: 9, localZ: 10, quadrant: 0 },
  { x: -116, z: -160, localX: 4, height: 7, localZ: 2, quadrant: 3 },
  { x: -10, z: -154, localX: 11, height: 5, localZ: 4, quadrant: 2 },
  { x: -76, z: -139, localX: 13, height: 6, localZ: 13, quadrant: 0 },
  { x: -194, z: -109, localX: 14, height: 8, localZ: 4, quadrant: 2 },
  { x: -58, z: -109, localX: 5, height: 6, localZ: 14, quadrant: 1 },
  { x: -41, z: -87, localX: 4, height: 9, localZ: 9, quadrant: 1 },
  { x: -17, z: -49, localX: 4, height: 4, localZ: 0, quadrant: 3 },
  { x: -58, z: -43, localX: 15, height: 8, localZ: 1, quadrant: 2 },
  { x: -66, z: -42, localX: 3, height: 9, localZ: 12, quadrant: 1 },
]);

/* SHA-256 of the RGB portal texture returned by the original worker for the
 * 200x200 tile at (-200, -200), excluding its packed-response header. */
const tile = renderView(0n, -200, -200, 200, 200, 1).terrain;
const rgb = Buffer.alloc(tile.length * 3);
for (let i = 0; i < tile.length; ++i) {
  const color = tile[i] ? [100, 100, 50] : [20, 20, 40];
  rgb[i * 3] = color[0];
  rgb[i * 3 + 1] = color[1];
  rgb[i * 3 + 2] = color[2];
}
assert.strictEqual(crypto.createHash("sha256").update(rgb).digest("hex"),
  "6a3353a28db3efc530bd5b6e025f0367321a2cbe0bffed7199c69f7b842bfe8f");

/* The initial browser tile is the most important blank-map regression. */
const initialTile = renderView(0n, 0, 0, 200, 200, 1).terrain;
const initialRgb = Buffer.alloc(initialTile.length * 3);
for (let i = 0; i < initialTile.length; ++i) {
  const island = initialTile[i] !== 0;
  initialRgb[i * 3] = island ? 100 : 20;
  initialRgb[i * 3 + 1] = island ? 100 : 20;
  initialRgb[i * 3 + 2] = island ? 50 : 40;
}
assert.strictEqual(crypto.createHash("sha256").update(initialRgb).digest("hex"),
  "06c910fe528d198c784e2d2742da0fa8a9859e2aa728bd4532f2faea4ee3173d");
const initialReachable = renderView(0n, 0, 0, 200, 200, 1).reachable;
assert.strictEqual(crypto.createHash("sha256").update(initialReachable).digest("hex"),
  "20066352ee76369f9ac0ab481db2ad3ded5084843c72bb5016ce999dfb6674cb");
for (let i = 0; i < 200; ++i)
  assert.deepStrictEqual([...initialReachable.slice((i * 200 + i) * 4, (i * 200 + i + 1) * 4)],
    [150, 0, 0, 100]);
assert.strictEqual(crypto.createHash("sha256").update(
  renderView(0n, 0, 0, 200, 200, 1, undefined, 32).reachable).digest("hex"),
  "647503d37f3895d19bd4dc9e061bbbd15f31c2ab93b4ffa468aa8bedfe9a5a52");

/* The red overlay identifies priority zero chunks independently of route
 * reachability. This point is a regression fixture; red means selected and
 * currently unreachable. */
assert.deepStrictEqual(reachableColor(false, 1, 1025, 1024), [150, 0, 0, 100]);
assert.deepStrictEqual(reachableColor(true, 1, 1025, 1024), [150, 100, 50, 100]);

/* The original target task uses a 900-tick availability bitset.  This route
 * is the captured `trigger foo 5c+10 protect 3` task from the wasm worker. */
const route = [{ chunks: 5, offset: 10, operations: [
  { delay: 0, chunks: 0, coordinate: 0, duration: 3 },
] }];
assert.strictEqual(pathAvailable(10, 20, 10, 21, route, 32), true);
assert.strictEqual(pathAvailable(10, 20, 11, 21, route, 32), false);
assert.strictEqual(pathAvailable(10, 20, 10, 20, route, 32), false);
assert.strictEqual(pathAvailable(10, 20, 10, 21, [
  { chunks: 0, offset: 0, operations: [
    { delay: 0, chunks: 0, coordinate: 0, duration: 900 },
  ] },
], 32), false);

const blockingFm = [{ chunks: 0, offset: 0, operations: [
  { delay: 0, chunks: 1, coordinate: 0, duration: 900 },
] }];
assert.strictEqual(pathAvailable(10, 20, 10, 100, blockingFm, 32), false,
  "an FM crossing protects all departure ticks when its duration is 900");
assert.strictEqual(pathAvailable(10, 20, 10, 21, blockingFm, 32), true,
  "an FM has no protection event before the route crosses a hash bucket");

/* Demo-video route fixture: the reachable/unreachable pattern along the
 * world-border line is part of the flying-machine overlay behavior. */
const demoTimings = globalThis.PortalScheduler.parseTimings(
  ("trigger fml 0 delay 1 protect 5 delay 180 protect 5 delay 20 fm 96c-87 234 " +
   "trigger fm2 1800 trigger fmc 24c-12 delay 1 protect 5 delay 180 protect 5 " +
   "delay 20 fm 72c+44 102 trigger chunk 96c+1723 delay 1 protect 5 " +
   "delay 189 protect 154").split(/ +/));
const demoRoute = globalThis.PortalScheduler.toRoute(demoTimings);
assert.deepStrictEqual(
  Array.from({ length: 12 }, (_, index) => pathAvailable(
    -1647569, -3, -1874999 + index, -3, demoRoute, 32768)),
  [true, true, false, false, true, false, true, true, true, true, true, true],
  "the demo route must preserve its alternating reachable chunks");
assert.strictEqual(pathAvailable(-20, 30, -1875000, 30, demoRoute, 16), false,
  "a distant border target must preserve the fully blocked result");
const routedReachable = renderView(123n, 0, 0, 200, 200, 1, undefined, 32,
  (x, z) => pathAvailable(10, 20, x, z, route, 32)).reachable;
assert.strictEqual(crypto.createHash("sha256").update(routedReachable).digest("hex"),
  "85e5ffb6539385325ea2940cf78da637166971418211f47dee79eba45cc21bba");

/* Additional worker-oracle tile hashes cover a different seed, both signs
 * of the tile coordinates, and a tile outside the initial fixture. */
for (const [seed, minX, minZ, expected] of [
  [123n, -200, -200, "6ef8b0723fed29e68c4d75824033b2e1d4ec66556ad01b61d143c6e278306ebf"],
  [0n, 100, -300, "783f9a4f8cd81af467dc5fb91cadfe8eaf169b4d8d1755787ced67121e4451fa"],
  [987654321n, 512, -512, "7e91bfe437f920e7113c285c81c22a30b7136694fcb2fd510674eb28e04dc607"],
]) {
  const data = renderView(seed, minX, minZ, 200, 200).terrain;
  const bytes = Buffer.alloc(data.length * 3);
  for (let i = 0; i < data.length; ++i) {
    const island = data[i] !== 0;
    bytes[i * 3] = island ? 100 : 20;
    bytes[i * 3 + 1] = island ? 100 : 20;
    bytes[i * 3 + 2] = island ? 50 : 40;
  }
  assert.strictEqual(crypto.createHash("sha256").update(bytes).digest("hex"), expected);
}

console.log("portal-core tests passed");
