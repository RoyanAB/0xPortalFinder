const assert = require("assert");

const messages = [];
global.self = {
  postMessage(message) { messages.push(message); },
};
global.importScripts = (...paths) => paths.forEach((path) => require(`../${path}`));
require("../portal-worker.js");

self.onmessage({ data: {
  type: "view", requestId: 7, seed: "0", minX: -200, minZ: -200,
  width: 200, height: 200, sampleStep: 1,
} });

const tiles = messages.filter((message) => message.type === "tile");
const result = messages.find((message) => message.type === "view");
assert.strictEqual(tiles.length, 1);
assert.strictEqual(tiles[0].requestId, 7);
assert.strictEqual(tiles[0].terrain.length, 200 * 200);
assert.strictEqual(tiles[0].reachable.length, 200 * 200 * 4);
assert.ok([...tiles[0].terrain].some(Boolean), "view must contain End islands");
assert.ok(result);
assert.strictEqual(result.candidates.length, 12);

messages.length = 0;
self.onmessage({ data: {
  type: "view", requestId: 9, seed: "123", minX: 0, minZ: 0,
  width: 200, height: 200, sampleStep: 1, hashsetSize: 32,
  start: { x: 10, z: 20 },
  route: [{ chunks: 5, offset: 10, operations: [
    { delay: 0, chunks: 0, coordinate: 0, duration: 3 },
  ] }],
} });
const routedTile = messages.find((message) => message.type === "tile");
assert.deepStrictEqual([...routedTile.reachable.slice((21 * 200 + 10) * 4, (21 * 200 + 11) * 4)],
  [0, 100, 50, 100]);
assert.deepStrictEqual([...routedTile.reachable.slice((21 * 200 + 11) * 4, (21 * 200 + 12) * 4)],
  [0, 0, 0, 0]);

messages.length = 0;
self.onmessage({ data: {
  type: "search", requestId: 8, seed: "0", minX: -1998, minZ: -247,
  width: 1, height: 1,
} });
assert.deepStrictEqual(messages, [{
  type: "result", requestId: 8,
  candidates: [{ x: -1998, z: -247, localX: 7, height: 4, localZ: 2, quadrant: 3 }],
}]);

messages.length = 0;
self.onmessage({ data: {
  type: "search", requestId: 13, seed: "0", minX: -1416, minZ: -2000,
  width: 1, height: 1, allowBlockedChorus: true,
} });
assert.deepStrictEqual(messages, [{
  type: "result", requestId: 13,
  candidates: [{ x: -1416, z: -2000, localX: 9, height: 8, localZ: 11, quadrant: 0,
    chorusBlocks: [
      { x: 11, z: 10 }, { x: 20, z: 21 }, { x: 10, z: 12 }, { x: 22, z: 22 },
    ] }],
}], "the worker must forward the blocked-chorus option");

messages.length = 0;
self.onmessage({ data: {
  type: "view", requestId: 12, seed: "0", minX: 0, minZ: 0,
  width: 64, height: 64, sampleStep: 1, hashsetSize: 32,
  start: { x: 10, z: 20 },
  route: [{ chunks: 0, offset: 0, operations: [
    { delay: 0, chunks: 1, coordinate: 0, duration: 900 },
  ] }],
} });
const fmTile = messages.find((message) => message.type === "tile");
assert.deepStrictEqual([...fmTile.reachable.slice((42 * 64 + 10) * 4,
  (42 * 64 + 11) * 4)], [150, 0, 0, 100],
"a 900-tick FM crossing must make its hash-aligned target unreachable");

messages.length = 0;
self.onmessage({ data: {
  type: "view", requestId: 10, seed: "0", minX: 0, minZ: 0,
  width: 0, height: 200,
} });
assert.deepStrictEqual(messages, [{
  type: "error", requestId: 10, message: "invalid map dimensions",
}]);

messages.length = 0;
self.onmessage({ data: { type: "unrecognized", requestId: 11 } });
assert.deepStrictEqual(messages, [], "unknown worker messages must be ignored");

console.log("portal-worker tests passed");
