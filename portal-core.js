/* Readable Minecraft 1.12 End gateway/search core. */
// Reference TheEndChunkGenerator.java
(function (root) {
  "use strict";
  if (!root.PortalRoute && typeof require === "function") require("./portal-route.js");
  const MASK = (1n << 48n) - 1n;
  const MULTIPLIER = 0x5deece66dn;
  const MAX_CANDIDATES = 4096;

  /* Java's End generator uses float locals for island heights. JavaScript
   * evaluates arithmetic on Number values, so every float operation must be
   * rounded explicitly; rounding only the final expression is not enough. */
  const f32 = Math.fround;
  const floatAdd = (a, b) => f32(a + b);
  const floatSub = (a, b) => f32(a - b);
  const floatMul = (a, b) => f32(a * b);
  const floatSqrt = (value) => f32(Math.sqrt(value));

  function int32(value) { return value | 0; }

  function javaLongSquareSum(x, z) {
    const longX = BigInt(int32(x)), longZ = BigInt(int32(z));
    return longX * longX + longZ * longZ;
  }

  class JavaRandom {
    constructor(seed) { this.state = (BigInt(seed) ^ MULTIPLIER) & MASK; }
    next(bits) {
      this.state = (this.state * MULTIPLIER + 0xbn) & MASK;
      return Number(this.state >> BigInt(48 - bits));
    }
    nextInt(bound) {
      bound |= 0;
      if (bound <= 0) return this.next(32) | 0;
      if ((bound & -bound) === bound)
        return Number((BigInt(bound) * BigInt(this.next(31))) >> 31n);
      for (;;) {
        const bits = this.next(31);
        const value = bits % bound;
        if (bits - value + bound - 1 < 0x80000000) return value;
      }
    }
    nextDouble() { return (this.next(26) * 134217728 + this.next(27)) / 9007199254740992; }
  }

  function shuffle(random) {
    const permutation = new Uint8Array(256);
    for (let i = 0; i < 256; ++i) permutation[i] = i;
    for (let i = 0; i < 256; ++i) {
      const j = i + random.nextInt(256 - i);
      [permutation[i], permutation[j]] = [permutation[j], permutation[i]];
    }
    return permutation;
  }

  class EndNoise {
    constructor(seed) {
      const random = new JavaRandom(seed);
      for (let octave = 0; octave < 66; ++octave) {
        random.nextDouble(); random.nextDouble(); random.nextDouble();
        for (let i = 0; i < 256; ++i) random.nextInt(256 - i);
      }
      random.nextDouble(); random.nextDouble(); random.nextDouble();
      this.permutation = shuffle(random);
    }

    simplex(x, z) {
      const skew = 0.3660254037844386;
      const unskew = 0.21132486540518713;
      const cellX = Math.floor(x + (x + z) * skew);
      const cellZ = Math.floor(z + (x + z) * skew);
      const origin = (cellX + cellZ) * unskew;
      const x0 = x - (cellX - origin), z0 = z - (cellZ - origin);
      const xGreater = x0 > z0;
      const stepX = xGreater ? 1 : 0, stepZ = xGreater ? 0 : 1;
      const x1 = x0 - stepX + unskew, z1 = z0 - stepZ + unskew;
      const x2 = x0 - 1 + 2 * unskew, z2 = z0 - 1 + 2 * unskew;
      const p = this.permutation;
      const h0 = p[(p[cellZ & 255] + cellX) & 255];
      const h1 = p[(p[(cellZ + stepZ) & 255] + cellX + stepX) & 255];
      const h2 = p[(p[(cellZ + 1) & 255] + cellX + 1) & 255];
      return 70 * (corner(h0, x0, z0) + corner(h1, x1, z1) + corner(h2, x2, z2));
    }

    islandNoise(chunkX, chunkZ, dx, dz) {
      chunkX = int32(chunkX); chunkZ = int32(chunkZ);
      dx = int32(dx); dz = int32(dz);
      let x = f32(Math.imul(chunkX, 2) + dx), z = f32(Math.imul(chunkZ, 2) + dz);
      let height = floatSub(100, floatMul(floatSqrt(floatAdd(floatMul(x, x), floatMul(z, z))), 8));
      height = Math.min(80, Math.max(-100, height));
      for (let i = -12; i <= 12; ++i) for (let j = -12; j <= 12; ++j) {
        const islandX = int32(chunkX + i), islandZ = int32(chunkZ + j);
        if (javaLongSquareSum(islandX, islandZ) <= 4096n) continue;
        if (this.simplex(islandX, islandZ) >= -0.9) continue;
        const islandAbsX = f32(Math.abs(f32(islandX)));
        const islandAbsZ = f32(Math.abs(f32(islandZ)));
        const radiusSum = floatAdd(floatMul(islandAbsX, 3439), floatMul(islandAbsZ, 147));
        const radius = f32(radiusSum % 13 + 9);
        x = f32(dx - i * 2); z = f32(dz - j * 2);
        let islandHeight = floatSub(100,
          floatMul(floatSqrt(floatAdd(floatMul(x, x), floatMul(z, z))), radius));
        islandHeight = Math.min(80, Math.max(-100, islandHeight));
        if (islandHeight > height) height = islandHeight;
      }
      return height;
    }

    hasIslandHeight40(x, z) {
      return javaLongSquareSum(x, z) > 4096n && this.islandNoise(x, z, 1, 1) >= 40;
    }

    /* The decompiled worker evaluates this predicate independently for every
     * pixel.  That is exact, but it needlessly evaluates the same simplex
     * value hundreds of times.  A map tile can first collect the active
     * islands, then rasterize only the small circles that can reach height
     * 40.  The final comparisons intentionally use the same float32 steps as
     * islandNoise(). */
    makeActiveIslands(minX, minZ, maxX, maxZ) {
      const islands = [];
      for (let x = minX - 12; x <= maxX + 12; ++x) {
        for (let z = minZ - 12; z <= maxZ + 12; ++z) {
          if (javaLongSquareSum(x, z) <= 4096n || this.simplex(x, z) >= -0.9) continue;
          const radiusSum = floatAdd(
            floatMul(f32(Math.abs(f32(x))), 3439),
            floatMul(f32(Math.abs(f32(z))), 147));
          islands.push({ x, z, radius: f32(radiusSum % 13 + 9) });
        }
      }
      return islands;
    }

    renderIslandMask(minX, minZ, width, height, activeIslands = null) {
      const mask = new Int16Array(width * height);
      const maxX = minX + width - 1, maxZ = minZ + height - 1;
      const islands = activeIslands || this.makeActiveIslands(minX, minZ, maxX, maxZ);
      /* f_y() is a 25x25 search around each displayed chunk.  Inverting that
       * loop lets us rasterize each small island footprint once instead of
       * testing every island against every pixel.  The arithmetic inside the
       * footprint is kept byte-for-byte equivalent to f_y(). */
      for (const island of islands) {
        const limit = Math.ceil(30 / island.radius);
        const firstX = Math.max(minX, island.x - limit);
        const lastX = Math.min(maxX, island.x + limit);
        const firstZ = Math.max(minZ, island.z - limit);
        const lastZ = Math.min(maxZ, island.z + limit);
        for (let chunkZ = firstZ; chunkZ <= lastZ; ++chunkZ) {
          if (javaLongSquareSum(firstX, chunkZ) <= 4096n &&
              javaLongSquareSum(lastX, chunkZ) <= 4096n) continue;
          for (let chunkX = firstX; chunkX <= lastX; ++chunkX) {
            if (javaLongSquareSum(chunkX, chunkZ) <= 4096n) continue;
            const localX = f32(1 + (chunkX - island.x) * 2);
            const localZ = f32(1 + (chunkZ - island.z) * 2);
            const distance = floatSqrt(floatAdd(floatMul(localX, localX), floatMul(localZ, localZ)));
            if (floatSub(100, floatMul(distance, island.radius)) >= 40)
              mask[(chunkZ - minZ) * width + chunkX - minX] = 1;
          }
        }
      }
      return mask;
    }
  }

  function corner(hash, x, z) {
    const t = 0.5 - x * x - z * z;
    if (t < 0) return 0;
    const gradients = [x + z, -x + z, x - z, -x - z, x, -x, x, -x, z, -z, z, -z];
    const t2 = t * t;
    return t2 * t2 * gradients[hash % 12];
  }

  // gateway check for a given chunk
  function gatewayRoll(cX, cZ) {
    // getChunk's this.random.setSeed()
    // The chunk must be populated immediately after generation, without any other chunks manipulating
    // the rng by generating or populating.
    const random = new JavaRandom(BigInt(cX) * 341873128712n + BigInt(cZ) * 132897987541n);

    // populateChunk, islandNoise > 40.0F
    // int chorusFlowerCount = this.random.nextInt(5);
    // assume chorusFlowerCount == 0, otherwise chorus flower placement advances RNG
    if (random.nextInt(5) !== 0) return null;

    // 1/700 chance of having an end gateway
    if (random.nextInt(700) !== 0) return null;

    // calculate end gateway placement
    const offsetX = random.nextInt(16);
    const offsetZ = random.nextInt(16);
    return { x: cX, z: cZ, localX: (offsetX + 8) & 15, height: random.nextInt(7) + 4,
      localZ: (offsetZ + 8) & 15, quadrant: (offsetX > 7 ? 1 : 0) | (offsetZ < 8 ? 0 : 2) };
  }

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

  function scan(seed, minX, minZ, width, height, onProgress) {
    const results = [], total = width * height;
    let done = 0;
    for (let z = minZ; z < minZ + height; ++z) {
      for (let x = minX; x < minX + width; ++x) {
        const candidate = gatewayRoll(x, z);
        if (candidate) {
          results.push(candidate);
          if (results.length === MAX_CANDIDATES) return results;
        }
        ++done;
      }
      onProgress?.(done, total);
    }
    return results;
  }

  /* Produce the data needed by one readable map view. The original worker
   * generated a texture for visible 200x200 tiles and searched the same
   * chunks for gateway candidates. */
  function renderView(seed, minX, minZ, width, height, sampleStep = 1, onTile,
                     hashsetSize = 0, pathClear = () => false) {
    const noise = new EndNoise(seed);
    const candidates = [];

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
    scanArea: for (let z = minZ; z < minZ + height; ++z) {
      for (let x = minX; x < minX + width; ++x) {
        const candidate = gatewayRoll(x, z);
        if (candidate) {
          candidates.push(candidate);
          if (candidates.length === MAX_CANDIDATES) break scanArea;
        }
      }
    }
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
