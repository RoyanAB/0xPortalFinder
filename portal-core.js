/* Readable Minecraft 1.12 End gateway/search core. */
(function (root) {
  "use strict";
  if (!root.PortalRoute && typeof require === "function") require("./portal-route.js");
  if (!root.PortalGateway && typeof require === "function") require("./portal-gateway.js");
  const gateway = root.PortalGateway;
  if (!gateway) throw new Error("portal-gateway.js must be loaded before portal-core.js");
  const { JavaRandom, EndNoise, gatewayRoll, scan } = gateway;

  /* The worker's reachable texture is an RGBA overlay.  Its path solver
   * supplies pathClear; the red mask identifies priority zero chunks. */
  function reachableColor(pathClear, x, z, hashsetSize) {
    const mixed = ((x ^ z) ^ ((x ^ z) >> 16)) | 0;
    const highlighted = ((hashsetSize - 1) & mixed) === 0;
    if (!pathClear) return highlighted ? [150, 0, 0, 100] : [0, 0, 0, 0];
    return highlighted ? [150, 100, 50, 100] : [0, 100, 50, 100];
  }

  function pathAvailable(startX, startZ, targetX, targetZ, route = [], align = 1) {
    startX |= 0;
    startZ |= 0;
    targetX |= 0;
    targetZ |= 0;
    if (startX === targetX && startZ === targetZ) return false;
    if (startX !== targetX && startZ !== targetZ) return false;
    if (!route || route.length === 0) return true;
    return root.PortalRoute.available(
      { x: startX, z: startZ }, { x: targetX, z: targetZ }, align, route);
  }

  function renderReachableTexture(minX, minZ, width, height, hashsetSize = 0,
                                  pathClear = () => false) {
    const texture = new Uint8ClampedArray(width * height * 4);
    for (let z = 0; z < height; ++z) for (let x = 0; x < width; ++x) {
      const color = reachableColor(pathClear(minX + x, minZ + z), minX + x, minZ + z,
        hashsetSize);
      const offset = (z * width + x) * 4;
      texture.set(color, offset);
    }
    return texture;
  }

  /* Produce the data needed by one readable map view. The original worker
   * generated a texture for visible 200x200 tiles and searched the same
   * chunks for gateway candidates. */
  function renderView(seed, minX, minZ, width, height, sampleStep = 1, onTile,
                     hashsetSize = 0, pathClear = () => false,
                     allowBlockedChorus = false) {
    const noise = new EndNoise(seed);

    const step = Math.max(1, sampleStep | 0);
    const sampleWidth = Math.ceil(width / step);
    const sampleHeight = Math.ceil(height / step);
    const terrain = onTile ? null : new Int16Array(sampleWidth * sampleHeight);
    const reachableTexture = onTile ? null : new Uint8ClampedArray(sampleWidth * sampleHeight * 4);
    for (let tileZ = 0; tileZ < sampleHeight; tileZ += 200) {
      for (let tileX = 0; tileX < sampleWidth; tileX += 200) {
        const tileWidth = Math.min(200, sampleWidth - tileX);
        const tileHeight = Math.min(200, sampleHeight - tileZ);
        const tileMinX = minX + tileX * step + Math.floor(step / 2);
        const tileMinZ = minZ + tileZ * step + Math.floor(step / 2);
        const tile = step === 1
          ? noise.renderIslandMask(tileMinX, tileMinZ, tileWidth, tileHeight,
            noise.makeActiveIslands(tileMinX - 4, tileMinZ - 4,
              tileMinX + tileWidth - 1 + 4, tileMinZ + tileHeight - 1 + 4))
          : new Int16Array(tileWidth * tileHeight);
        if (step !== 1) for (let z = 0; z < tileHeight; ++z) {
          for (let x = 0; x < tileWidth; ++x) {
            const chunkX = tileMinX + x * step;
            const chunkZ = tileMinZ + z * step;
            tile[z * tileWidth + x] = noise.hasIslandHeight40(chunkX, chunkZ) ? 1 : 0;
          }
        }
        const reachable = renderReachableTexture(tileMinX, tileMinZ, tileWidth, tileHeight,
          hashsetSize, pathClear);
        if (terrain) for (let z = 0; z < tileHeight; ++z) for (let x = 0; x < tileWidth; ++x)
          terrain[(tileZ + z) * sampleWidth + tileX + x] = tile[z * tileWidth + x];
        if (reachableTexture) for (let z = 0; z < tileHeight; ++z) for (let x = 0; x < tileWidth; ++x) {
          const source = (z * tileWidth + x) * 4;
          const destination = ((tileZ + z) * sampleWidth + tileX + x) * 4;
          reachableTexture.set(reachable.subarray(source, source + 4), destination);
        }
        onTile?.({
          minX: tileMinX,
          minZ: tileMinZ,
          width: tileWidth,
          height: tileHeight,
          sampleStep: step,
          terrain: tile,
          reachable,
        });
      }
    }

    /* Terrain is the visible part of a view, so it is delivered before the
     * comparatively expensive gateway scan. The completed view still has the
     * same candidate set; only the useful progressive-render order differs. */
    const candidates = scan(minX, minZ, width, height, allowBlockedChorus);
    return {
      candidates, terrain, reachable: reachableTexture,
      sampleWidth, sampleHeight, sampleStep: step,
    };
  }

  root.PortalCore = {
    JavaRandom, EndNoise, gatewayRoll, scan, reachableColor,
    renderReachableTexture, renderView, pathAvailable,
  };
})(typeof self === "undefined" ? globalThis : self);
