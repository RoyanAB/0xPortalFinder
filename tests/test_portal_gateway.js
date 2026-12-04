const assert = require("assert");

const gateway = require("../portal-gateway.js");
assert.strictEqual(globalThis.PortalGateway, gateway);

assert.deepStrictEqual(gateway.gatewayRoll(-1998, -247), {
  x: -1998, z: -247, localX: 7, height: 4, localZ: 2, quadrant: 3,
});
assert.deepStrictEqual(gateway.gatewayRoll(-1416, -2000, true), {
  x: -1416, z: -2000, localX: 9, height: 8, localZ: 11, quadrant: 0,
  chorusBlocks: [
    { x: 11, z: 10 }, { x: 20, z: 21 }, { x: 10, z: 12 }, { x: 22, z: 22 },
  ],
}, "blocked chorus attempts must advance only their placement RNG");

const noise = new gateway.EndNoise(0n);
assert.strictEqual(noise.simplex(-33, 1), -0.41623380476152794);
assert.strictEqual(noise.simplex(100, 100), 0.8199962338036934);
assert.strictEqual(noise.hasIslandHeight40(0, 0), false);
assert.strictEqual(noise.hasIslandHeight40(-510, -512), true);

assert.deepStrictEqual(gateway.scan(-1998, -247, 1, 1), [
  { x: -1998, z: -247, localX: 7, height: 4, localZ: 2, quadrant: 3 },
]);

assert.deepStrictEqual(gateway.scan(-250, 190, 10, 10), [
  { x: -244, z: 192, localX: 13, height: 4, localZ: 4, quadrant: 2 },
]);

console.log("portal-gateway tests passed");
