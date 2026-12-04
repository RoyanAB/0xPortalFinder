/* Readable Canvas 2D port of the original tiled End map UI. */
(function () {
  "use strict";

  const canvas = document.getElementById("map");
  const output = document.getElementById("output");
  const input = document.getElementById("input");
  const markerRoot = document.getElementById("markers");
  const seedForm = document.getElementById("seed-form");
  const seedInput = document.getElementById("seed-input");
  const teleporter = document.getElementById("tp");
  const coordinateMode = document.getElementById("coordinate-mode");
  const coordinateX = document.getElementById("coordinate-x");
  const coordinateZ = document.getElementById("coordinate-z");
  const coordinateGo = document.getElementById("coordinate-go");
  const seedGatewayFilter = document.getElementById("show-seed-gateways");
  const relativeCoordinatesOption = document.getElementById("show-relative-coordinates");
  const populatingChunkGatewaysOption = document.getElementById("show-populating-chunk-gateways");
  const blockedChorusOption = document.getElementById("allow-blocked-chorus");
  const closestGatewayDistanceOption = document.getElementById("show-closest-gateway-distance");
  const context = canvas.getContext("2d");
  let worker = null;
  try {
    worker = new Worker("portal-worker.js");
  } catch (error) {
    /* The map is still fully usable without workers. This also makes the
     * source-only site work in embedded documents with worker restrictions. */
    worker = null;
  }
  const core = window.PortalCore || globalThis.PortalCore;
  const scheduler = window.PortalScheduler || globalThis.PortalScheduler;

  const state = {
    seed: 1n,
    centerX: 0,
    centerZ: 0,
    /* The original initializes the map at its fourth power-of-two zoom
     * step; scale is pixels per chunk in this Canvas renderer. */
    scale: 4,
    candidates: [],
    terrainTiles: [],
    viewArea: null,
    requestId: 0,
    drag: null,
    startingChunk: null,
    hashsetSize: 0,
    timings: [],
    route: [],
    preserveViewWhileLoading: false,
    pendingTiles: null,
    viewLoading: false,
    responseReceived: false,
    fallbackStarted: false,
    hoveredGatewayKey: null,
  };
  const labelElements = new Map();
  const iconElements = new Map();
  const edgeLabelElements = new Map();
  let seedNoise = null;
  let seedNoiseValue = null;

  function print(line) {
    console.log(line);
    if (line === "~clear~") output.textContent = "";
    else output.textContent += `${line}\n`;
    output.scrollTop = output.scrollHeight;
  }

  function clamp(value, low, high) {
    return Math.max(low, Math.min(high, value));
  }

  function visibleArea() {
    const width = Math.ceil(canvas.width / state.scale) + 4;
    const height = Math.ceil(canvas.height / state.scale) + 4;
    return {
      minX: Math.floor(state.centerX - width / 2),
      minZ: Math.floor(state.centerZ - height / 2),
      width,
      height,
    };
  }

  function containsArea(outer, inner) {
    return outer && inner.minX >= outer.minX && inner.minZ >= outer.minZ &&
      inner.minX + inner.width <= outer.minX + outer.width &&
      inner.minZ + inner.height <= outer.minZ + outer.height;
  }

  function terrainColor(island) {
    /* Recovered from generate_portal_gen_texture in the worker: the map is
     * an island mask, not a height gradient. */
    return island ? "rgb(100,100,50)" : null;
  }

  function chunkToPixel(chunkX, chunkZ) {
    return [
      canvas.width / 2 + (chunkX - state.centerX) * state.scale,
      canvas.height / 2 + (chunkZ - state.centerZ) * state.scale,
    ];
  }

  function gatewayPlacement(marker) {
    const chorusInNorthwest = (marker.chorusBlocks || []).some(({ x, z }) => x < 16 && z < 16);
    if (populatingChunkGatewaysOption?.checked === false &&
        (marker.quadrant === 0 || chorusInNorthwest)) return null;
    if (seedGatewayFilter?.checked) {
      if (seedNoiseValue !== state.seed) {
        seedNoise = core?.EndNoise ? new core.EndNoise(state.seed) : null;
        seedNoiseValue = state.seed;
      }
      // populateChunk: the chunk must be outside central 1024 void and islandNoise must be > 40.0F
      if (seedNoise && !seedNoise.hasIslandHeight40(marker.x, marker.z)) return null;
    }
    const offsetX = marker.localX + ((marker.quadrant & 1) ? 16 : 0);
    const offsetZ = marker.localZ + ((marker.quadrant & 2) ? 16 : 0);
    return {
      x: marker.x + offsetX / 16,
      z: marker.z + offsetZ / 16,
      blockX: marker.x * 16 + offsetX,
      blockZ: marker.z * 16 + offsetZ,
    };
  }

  function gatewayKey(marker) {
    return `${marker.x},${marker.z},${marker.localX},${marker.height},${marker.localZ},${marker.quadrant}`;
  }

  function hoveredGatewayPlacement() {
    if (!state.hoveredGatewayKey) return null;
    for (const marker of state.candidates) {
      if (gatewayKey(marker) !== state.hoveredGatewayKey) continue;
      const placement = gatewayPlacement(marker);
      if (!placement) return null;
      return { marker, placement };
    }
    return null;
  }

  function drawHoveredGatewayArea() {
    const hovered = hoveredGatewayPlacement();
    if (!hovered) return;
    const [cornerX, cornerZ] = chunkToPixel(hovered.marker.x, hovered.marker.z);
    context.fillStyle = "rgba(160,64,224,0.65)";
    context.fillRect(cornerX + state.scale / 2, cornerZ + state.scale / 2,
      state.scale, state.scale);
  }

  function drawHoveredGatewayOutline() {
    const hovered = hoveredGatewayPlacement();
    if (!hovered) return;
    const [cornerX, cornerZ] = chunkToPixel(hovered.marker.x, hovered.marker.z);
    const edgeX = cornerX + state.scale;
    const edgeZ = cornerZ + state.scale;
    context.strokeStyle = "#ffff80";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(cornerX, cornerZ);
    context.lineTo(edgeX, cornerZ);
    context.lineTo(edgeX, edgeZ);
    context.lineTo(cornerX, edgeZ);
    context.lineTo(cornerX, cornerZ);
    context.stroke();
  }

  function drawTerrain() {
    for (const tile of state.terrainTiles) {
      const step = tile.sampleStep;
      const sampleSize = step * state.scale;
      const terrain = tile.terrain;
      for (let z = 0; z < tile.height; ++z) {
        let runStart = -1;
        for (let x = 0; x < tile.width; ++x) {
          const island = terrain[z * tile.width + x] !== 0;
          if (island && runStart < 0) runStart = x;
          if ((!island || x === tile.width - 1) && runStart >= 0) {
            const runEnd = island && x === tile.width - 1 ? x + 1 : x;
            const [pixelX, pixelZ] = chunkToPixel(
              tile.minX + runStart * step + 0.5, tile.minZ + z * step + 0.5);
            /* The matching chunk is the population source, while its
             * population area starts eight blocks into the chunk. In
             * chunk-space that is a half-chunk offset, followed by one
             * complete 16x16-block cell. */
            context.fillStyle = terrainColor(1);
            context.fillRect(pixelX, pixelZ,
              (runEnd - runStart) * sampleSize, sampleSize);
            runStart = -1;
          }
        }
      }
    }
  }

  function drawReachability() {
    if (state.scale === 1 && context.putImageData && context.createImageData) return;
    for (const tile of state.terrainTiles) {
      if (!tile.reachable) continue;
      const data = tile.reachable;
      for (let z = 0; z < tile.height; ++z) {
        let runStart = -1;
        let runColor = "";
        for (let x = 0; x < tile.width; ++x) {
          const offset = (z * tile.width + x) * 4;
          const alpha = data[offset + 3];
          const color = alpha
            ? `rgba(${data[offset]},${data[offset + 1]},${data[offset + 2]},${alpha / 255})`
            : "";
          if (color && color === runColor) {
            continue;
          }
          if (runStart >= 0) {
            const [pixelX, pixelZ] = chunkToPixel(
              tile.minX + runStart * tile.sampleStep, tile.minZ + z * tile.sampleStep);
            context.fillStyle = runColor;
            const sampleSize = tile.sampleStep * state.scale;
            context.fillRect(pixelX, pixelZ,
              (x - runStart) * sampleSize, sampleSize);
          }
          runStart = color ? x : -1;
          runColor = color;
        }
        if (runStart >= 0) {
          const [pixelX, pixelZ] = chunkToPixel(
            tile.minX + runStart * tile.sampleStep, tile.minZ + z * tile.sampleStep);
          context.fillStyle = runColor;
          const sampleSize = tile.sampleStep * state.scale;
          context.fillRect(pixelX, pixelZ,
            (tile.width - runStart) * sampleSize, sampleSize);
        }
      }
    }
  }

  function gridSpecification() {
    /* The original calls the closest zoom level 1. Canvas scale is the
     * inverse numbering: 128 pixels/chunk is level 1 and 1 pixel/chunk is
     * level 8. */
    const level = 8 - Math.round(Math.log2(state.scale));
    const labels = [1, 5, 5, 10, 50, 50, 100, 100];
    if (level <= 5) {
      return { major: labels[level - 1], minor: 1, medium: 10, bright: 100 };
    }
    return { major: labels[level - 1], minor: 100 / 16, medium: 50, bright: 100 };
  }

  function drawGrid() {
    const area = visibleArea();
    const { minor, medium, bright } = gridSpecification();
    const drawLines = (lineSpacing, color, width) => {
      context.strokeStyle = color;
      context.lineWidth = width;
      context.beginPath();
      const firstX = Math.ceil(area.minX / lineSpacing) * lineSpacing;
      const firstZ = Math.ceil(area.minZ / lineSpacing) * lineSpacing;
      for (let x = firstX; x <= area.minX + area.width; x += lineSpacing) {
        const pixelX = chunkToPixel(x, 0)[0];
        context.moveTo(pixelX, 0);
        context.lineTo(pixelX, canvas.height);
      }
      for (let z = firstZ; z <= area.minZ + area.height; z += lineSpacing) {
        const pixelZ = chunkToPixel(0, z)[1];
        context.moveTo(0, pixelZ);
        context.lineTo(canvas.width, pixelZ);
      }
      context.stroke();
    };

    drawLines(minor, "#282850", 1);
    if (medium !== minor) drawLines(medium, "#303060", 1.5);
    if (bright !== medium) drawLines(bright, "#404080", 2);
  }

  function drawWorldBorder() {
    /* Minecraft's default world border is 30,000,000 blocks from the
     * origin. The map is chunk-based, so its edge is at 1,875,000 chunks. */
    const border = 30_000_000 / 16;
    const left = chunkToPixel(-border, 0)[0];
    const right = chunkToPixel(border, 0)[0];
    const top = chunkToPixel(0, -border)[1];
    const bottom = chunkToPixel(0, border)[1];
    const x0 = clamp(left, 0, canvas.width);
    const x1 = clamp(right, 0, canvas.width);
    const y0 = clamp(top, 0, canvas.height);
    const y1 = clamp(bottom, 0, canvas.height);

    context.fillStyle = "rgba(64, 112, 192, 0.18)";
    if (left > 0) context.fillRect(0, 0, x0, canvas.height);
    if (right < canvas.width) context.fillRect(x1, 0, canvas.width - x1, canvas.height);
    if (x1 > x0 && top > 0) context.fillRect(x0, 0, x1 - x0, y0);
    if (x1 > x0 && bottom < canvas.height)
      context.fillRect(x0, y1, x1 - x0, canvas.height - y1);
  }

  function drawEdgeCoordinates() {
    const wanted = new Set();
    const { major } = gridSpecification();
    if (!markerRoot || !document.createElement) {
      for (const label of edgeLabelElements.values()) label.remove();
      edgeLabelElements.clear();
      return;
    }
    const area = visibleArea();

    function update(edge, coordinate, position) {
      const key = `${edge}:${coordinate}`;
      wanted.add(key);
      let label = edgeLabelElements.get(key);
      if (!label) {
        label = document.createElement("div");
        label.className = "map-marker";
        const block = document.createElement("div");
        const chunk = document.createElement("div");
        block.className = "map-marker__block";
        chunk.className = "map-marker__chunk";
        label.appendChild(block);
        label.appendChild(chunk);
        label.style.position = "fixed";
        label.style.pointerEvents = "none";
        markerRoot.appendChild(label);
        edgeLabelElements.set(key, label);
      }
      label.children[0].textContent = `b ${coordinate * 16}`;
      label.children[1].textContent = `c ${coordinate}`;
      label.style.left = label.style.right = label.style.top = label.style.bottom = "";
      if (edge === 0) {
        label.style.left = `${position}px`;
        label.style.top = "0px";
      } else if (edge === 1) {
        label.style.left = "0px";
        label.style.top = `${position}px`;
      } else if (edge === 2) {
        label.style.left = `${position}px`;
        label.style.bottom = "0px";
      } else {
        label.style.right = "0px";
        label.style.top = `${position}px`;
      }
    }

    /* visibleArea() includes a prefetch margin for terrain; edge labels use
     * the actual canvas bounds so their grid lines remain on-screen. */
    const visibleMinX = state.centerX - canvas.width / (2 * state.scale);
    const visibleMaxX = state.centerX + canvas.width / (2 * state.scale);
    const firstX = Math.ceil(visibleMinX / major) * major;
    for (let x = firstX; x <= visibleMaxX; x += major) {
      const pixel = chunkToPixel(x, 0)[0];
      if (pixel >= 0 && pixel <= canvas.width) update(2, x, pixel);
    }
    const visibleMinZ = state.centerZ - canvas.height / (2 * state.scale);
    const visibleMaxZ = state.centerZ + canvas.height / (2 * state.scale);
    const firstZ = Math.ceil(visibleMinZ / major) * major;
    for (let z = firstZ; z <= visibleMaxZ; z += major) {
      const pixel = chunkToPixel(0, z)[1];
      if (pixel >= 0 && pixel <= canvas.height) update(3, z, pixel);
    }
    /* Major lines are labeled; the thin minor lines are intentionally not. */
    for (const [key, label] of edgeLabelElements) {
      if (!wanted.has(key)) {
        label.remove();
        edgeLabelElements.delete(key);
      }
    }
  }

  function drawMarkers() {
    const visibleLabels = new Set();
    const visibleIcons = new Set();
    if (!markerRoot || !document.createElement) {
      for (const label of labelElements.values()) label.remove();
      labelElements.clear();
      for (const icon of iconElements.values()) icon.remove();
      iconElements.clear();
      return;
    }
    const quadrantNames = ["NW", "NE", "SW", "SE"];
    for (const marker of state.candidates) {
      const placement = gatewayPlacement(marker);
      if (!placement) continue;

      const showRelativeCoordinates = relativeCoordinatesOption?.checked === true;
      // localX/localZ are the gateway's coordinates within the chunk it is placed in.
      const portalX = showRelativeCoordinates ? marker.localX : placement.blockX;
      const portalZ = showRelativeCoordinates ? marker.localZ : placement.blockZ;
      const key = gatewayKey(marker);
      visibleLabels.add(key);

      if (state.scale >= 4) {
        visibleIcons.add(key);
        let icon = iconElements.get(key);
        if (!icon) {
          icon = document.createElement("span");
          icon.className = "map-gateway-icon";
          icon.style.position = "fixed";
          icon.style.pointerEvents = "none";
          const image = document.createElement("img");
          image.alt = "End gateway";
          image.draggable = false;
          const fallback = document.createElement("span");
          fallback.className = "map-gateway-icon__fallback";
          fallback.textContent = "■";
          fallback.style.display = "none";
          image.addEventListener("error", () => {
            image.style.display = "none";
            fallback.style.display = "block";
          });
          image.src = "https://minecraft.wiki/images/Ender_Pearl_JE3_BE2.png";
          icon.appendChild(image);
          icon.appendChild(fallback);
          markerRoot.appendChild(icon);
          iconElements.set(key, icon);
        }
        const [portalPixelX, portalPixelZ] = chunkToPixel(
          placement.x, placement.z);
        icon.style.left = `${portalPixelX}px`;
        icon.style.top = `${portalPixelZ}px`;

        if (blockedChorusOption?.checked === true) {
          for (const [index, chorus] of (marker.chorusBlocks || []).entries()) {
            const chorusKey = `${key}:chorus:${index}`;
            visibleIcons.add(chorusKey);
            let chorusIcon = iconElements.get(chorusKey);
            if (!chorusIcon) {
              chorusIcon = document.createElement("span");
              chorusIcon.className = "map-chorus-icon";
              chorusIcon.style.position = "fixed";
              chorusIcon.style.pointerEvents = "none";
              const image = document.createElement("img");
              image.alt = "Chorus flower";
              image.draggable = false;
              const fallback = document.createElement("span");
              fallback.className = "map-chorus-icon__fallback";
              fallback.textContent = "✿";
              fallback.style.display = "none";
              image.addEventListener("error", () => {
                image.style.display = "none";
                fallback.style.display = "block";
              });
              image.src = "https://minecraft.wiki/images/Chorus_Flower_JE2_BE2.png";
              chorusIcon.appendChild(image);
              chorusIcon.appendChild(fallback);
              markerRoot.appendChild(chorusIcon);
              iconElements.set(chorusKey, chorusIcon);
            }
            const [chorusPixelX, chorusPixelZ] = chunkToPixel(
              marker.x + chorus.x / 16, marker.z + chorus.z / 16);
            chorusIcon.style.left = `${chorusPixelX}px`;
            chorusIcon.style.top = `${chorusPixelZ}px`;
          }
        }
      }

      const lines = [
        `${marker.x} ${marker.z} ${quadrantNames[marker.quadrant] || "?"}`,
        `${showRelativeCoordinates ? "Gateway rel" : "Gateway"}: ${portalX} +${marker.height} ${portalZ}`,
        ...(marker.chorusBlocks || []).map(({ x, z }) => showRelativeCoordinates
          ? `chorus rel: ${x & 15} ${z & 15}`
          : `block chorus: ${marker.x * 16 + x} ${marker.z * 16 + z}`),
        `/tp @s ${marker.x * 16} ~ ${marker.z * 16}`,
      ];

      /* This is the original overlay's line-count rule. The overlay remains
       * present at every zoom; only the number of detail lines changes. */
      const visibleLines = state.scale >= 32 ? lines
        : state.scale >= 4 ? lines.slice(0, 2) : lines.slice(0, 1);
      let label = labelElements.get(key);
      if (!label) {
        label = document.createElement("div");
        label.className = "map-overlay";
        label.addEventListener("mouseenter", () => {
          state.hoveredGatewayKey = key;
          draw();
        });
        label.addEventListener("mouseleave", () => {
          if (state.hoveredGatewayKey !== key) return;
          state.hoveredGatewayKey = null;
          draw();
        });
        label.textContent = visibleLines.join("\n");
        markerRoot.appendChild(label);
        labelElements.set(key, label);
      } else if (label.textContent !== visibleLines.join("\n")) {
        label.textContent = visibleLines.join("\n");
      }
      /* Labels are anchored at the chunk's northwest corner. The portal's
       * local x/z values belong in the label text, not in its screen
       * position. Keep the text's top-left corner on the grid intersection. */
      const [cornerX, cornerZ] = chunkToPixel(marker.x, marker.z);
      label.style.left = `${cornerX}px`;
      label.style.top = `${cornerZ}px`;
      label.style.transform = "none";
    }
    for (const [key, label] of labelElements) {
      if (!visibleLabels.has(key)) {
        label.remove();
        labelElements.delete(key);
      }
    }
    for (const [key, icon] of iconElements) {
      if (!visibleIcons.has(key)) {
        icon.remove();
        iconElements.delete(key);
      }
    }
    if (state.hoveredGatewayKey && !visibleLabels.has(state.hoveredGatewayKey))
      state.hoveredGatewayKey = null;
  }

  function drawClosestGatewayLines() {
    if (closestGatewayDistanceOption?.checked !== true) return;
    let closestEuclid = null;
    let closestEuclidSq = Infinity;
    let closestManhattan = null;
    let closestManhattanDist = Infinity;
    for (const marker of state.candidates) {
      const placement = gatewayPlacement(marker);
      if (!placement) continue;
      const dx = placement.x - state.centerX;
      const dz = placement.z - state.centerZ;
      const euclidSq = dx * dx + dz * dz;
      if (euclidSq < closestEuclidSq) {
        closestEuclid = placement;
        closestEuclidSq = euclidSq;
      }
      const manhattanDistance = Math.abs(dx) + Math.abs(dz);
      if (manhattanDistance < closestManhattanDist) {
        closestManhattan = placement;
        closestManhattanDist = manhattanDistance;
      }
    }
    if (!closestEuclid || !closestManhattan) return;

    const [euclideanX, euclideanZ] = chunkToPixel(closestEuclid.x, closestEuclid.z);
    const [manhattanX, manhattanZ] = chunkToPixel(closestManhattan.x, closestManhattan.z);
    const centerX = canvas.width / 2;
    const centerZ = canvas.height / 2;
    const euclideanDistance = Math.hypot(
      closestEuclid.x - state.centerX, closestEuclid.z - state.centerZ) * 16;
    const manhattanDistance = (
      Math.abs(closestManhattan.x - state.centerX) +
      Math.abs(closestManhattan.z - state.centerZ)) * 16;
    const formatDistance = (distance) => Number.isInteger(distance) ? `${distance}` : `${distance.toFixed(1)}`;
    const pathMidpoint = (points) => {
      let total = 0;
      for (let i = 1; i < points.length; ++i)
        total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
      let remaining = total / 2;
      for (let i = 1; i < points.length; ++i) {
        const start = points[i - 1], end = points[i];
        const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
        if (remaining <= length) {
          const fraction = length === 0 ? 0 : remaining / length;
          return [start[0] + (end[0] - start[0]) * fraction,
            start[1] + (end[1] - start[1]) * fraction];
        }
        remaining -= length;
      }
      return points[points.length - 1];
    };
    const drawPath = (color, points, label) => {
      context.strokeStyle = color;
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(points[0][0], points[0][1]);
      for (const point of points.slice(1)) context.lineTo(point[0], point[1]);
      context.stroke();
      const [labelX, labelZ] = pathMidpoint(points);
      context.fillStyle = color;
      context.font = "12px monospace";
      context.fillText(label, labelX + 4, labelZ - 4);
    };
    drawPath("#6010E0E0", [[centerX, centerZ], [euclideanX, euclideanZ]], formatDistance(euclideanDistance));
    drawPath("#40A0E0E0", [[centerX, centerZ], [manhattanX, centerZ], [manhattanX, manhattanZ]], formatDistance(manhattanDistance));
    drawPath("#40A0E0E0", [[centerX, centerZ], [centerX, manhattanZ], [manhattanX, manhattanZ]], formatDistance(manhattanDistance));
  }

  function draw() {
    context.fillStyle = "rgb(20,20,40)";
    context.fillRect(0, 0, canvas.width, canvas.height);
    drawTerrain();
    drawReachability();
    drawWorldBorder();
    drawHoveredGatewayArea();
    drawGrid();
    drawHoveredGatewayOutline();
    drawClosestGatewayLines();
    drawEdgeCoordinates();
    drawMarkers();
    context.fillStyle = "#ffffff";
    context.fillRect(canvas.width / 2 - 2, canvas.height / 2 - 2, 4, 4);
  }

  let drawQueued = false;
  function drawSoon() {
    if (drawQueued) return;
    drawQueued = true;
    const frame = window.requestAnimationFrame ||
      ((callback) => window.setTimeout(callback, 0));
    frame(() => {
      drawQueued = false;
      draw();
    });
  }

  function requestView(preserveView = false) {
    const area = visibleArea();
    const currentRequest = ++state.requestId;
    state.viewArea = area;
    state.viewLoading = true;
    state.preserveViewWhileLoading = preserveView;
    state.pendingTiles = preserveView ? [] : null;
    if (!preserveView) {
      state.candidates = [];
      state.terrainTiles = [];
    }
    state.responseReceived = false;
    state.fallbackStarted = false;
    draw();

    /* The native renderer generates 200x200 chunk tiles. Keep one sample per
     * chunk; the worker emits tiles incrementally so the map remains live. */
    const sampleStep = 1;
    const message = {
      type: "view",
      requestId: currentRequest,
      seed: state.seed.toString(),
      ...area,
      sampleStep,
      hashsetSize: state.hashsetSize,
      start: state.startingChunk,
      route: state.route,
      allowBlockedChorus: blockedChorusOption?.checked === true,
    };
    try {
      worker?.postMessage(message);
    } catch (error) {
      print(`Error: worker ${error.message || error}`);
    }

    /* Keep the readable core usable when worker startup fails, when a worker
     * script is stale in a browser cache, and in documents that disallow
     * workers. A short delay lets a healthy worker send its first tile without
     * making the map appear empty on a slow machine. */
    window.setTimeout(() => {
      if (currentRequest !== state.requestId || state.responseReceived ||
          state.fallbackStarted || !core) return;
      renderViewOnMainThread(currentRequest, area);
    }, worker ? 750 : 0);
  }

  function renderViewOnMainThread(currentRequest, area) {
    if (currentRequest !== state.requestId || state.fallbackStarted || !core) return;
    state.fallbackStarted = true;
    try {
      const view = core.renderView(state.seed, area.minX, area.minZ, area.width, area.height,
        1, (tile) => {
          if (currentRequest !== state.requestId) return;
          const displayTile = { ...tile };
          state.terrainTiles.push(displayTile);
          if (state.preserveViewWhileLoading) state.pendingTiles.push(displayTile);
          drawSoon();
        }, state.hashsetSize,
        state.startingChunk
          ? (x, z) => core.pathAvailable(state.startingChunk.x, state.startingChunk.z,
            x, z, state.route, state.hashsetSize)
          : undefined,
        blockedChorusOption?.checked === true);
      if (currentRequest !== state.requestId) return;
      if (state.preserveViewWhileLoading) {
        state.terrainTiles = state.pendingTiles;
        state.pendingTiles = null;
        state.preserveViewWhileLoading = false;
      }
      state.candidates = view.candidates;
      state.responseReceived = true;
      state.viewLoading = false;
      draw();
    } catch (error) {
      print(`Error: ${error.message || error}`);
    }
  }

  /* The original command adapter uses small C decimal parsers rather than
   * JavaScript's stricter numeric conversion. They consume the leading
   * signed decimal prefix and return zero when no digits are present. */
  function parseCommandInteger(value) {
    const match = /^[+-]?\d+/.exec(value || "");
    return match ? Number.parseInt(match[0], 10) : 0;
  }

  function parseSeed(value) {
    const match = /^[+-]?\d+/.exec(value || "");
    return BigInt.asIntN(64, match ? BigInt(match[0]) : 0n);
  }

  function syncSeedInput() {
    if (seedInput) seedInput.value = String(state.seed);
  }

  function setSeedFromInput(event) {
    event?.preventDefault();
    if (!seedInput) return;
    state.seed = parseSeed(seedInput.value);
    syncSeedInput();
    print(`Setting seed to ${state.seed}`);
    requestView();
  }

  function parseStrictInteger(value) {
    if (!/^[+-]?\d+$/.test(value || "")) throw new Error("int expected");
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < -2147483648 || parsed > 2147483647)
      throw new Error("overflow while parsing integer");
    return parsed;
  }

  function parseStartCoordinate(value, current) {
    if (value === "~") return current;
    return parseStrictInteger(value);
  }

  function parseCoordinate(value, current) {
    if (value === "~") return current;
    if (value.startsWith("~")) return current + parseCommandInteger(value.slice(1));
    return parseCommandInteger(value);
  }

  function syncTpCoordinates() {
    if (!coordinateMode || !coordinateX || !coordinateZ) return;
    const chunkX = state.centerX;
    const chunkZ = state.centerZ;
    if (coordinateMode.value === "block") {
      coordinateX.value = String(Math.floor(chunkX * 16));
      coordinateZ.value = String(Math.floor(chunkZ * 16));
    } else {
      coordinateX.value = String(Math.floor(chunkX));
      coordinateZ.value = String(Math.floor(chunkZ));
    }
  }

  function setMapCenter(chunkX, chunkZ) {
    state.centerX = chunkX;
    state.centerZ = chunkZ;
    syncTpCoordinates();
  }

  function teleportFromInputs(event) {
    event?.preventDefault();
    if (!coordinateMode || !coordinateX || !coordinateZ) return;
    try {
      setViewFromCommand(coordinateMode.value, coordinateX.value, coordinateZ.value);
    } catch (error) {
      print(`Error: ${error.message}`);
    }
  }

  function setViewFromCommand(mode, xWord, zWord) {
    const divisor = mode === "block" ? 16 : 1;
    const currentX = state.centerX * divisor;
    const currentZ = state.centerZ * divisor;
    const x = parseCoordinate(xWord, currentX);
    const z = parseCoordinate(zWord, currentZ);
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error("coordinates must be integers");
    setMapCenter(Math.floor(x / divisor), Math.floor(z / divisor));
    print(`Centering on chunk ${state.centerX} ${state.centerZ} (Block ${state.centerX * 16} ${state.centerZ * 16})`);
    requestView();
  }

  function runCommand(commandLine) {
    let normalizedLine = commandLine.trim();
    if (normalizedLine.startsWith("/")) normalizedLine = normalizedLine.slice(1);
    const words = normalizedLine.trim().split(/\s+/);
    const command = words[0];
    if (!command) return;

    try {
      print(`> ${normalizedLine}:`);
      if (command === "seed") {
        if (words.length === 1) {
          print(`Seed is ${state.seed}`);
          return;
        }
        if (words.length !== 2) {
          print("usage: seed [numeric-seed]");
          return;
        }
        state.seed = parseSeed(words[1]);
        syncSeedInput();
        print(`Setting seed to ${state.seed}`);
        requestView();
      } else if (command === "tp") {
        const hasMode = words[1] === "block" || words[1] === "chunk";
        const mode = hasMode ? words[1] : "block";
        const offset = hasMode ? 1 : 0;
        if (words.length !== (hasMode ? 4 : 3)) {
          print("usage: tp [block/chunk] x z");
          return;
        }
        setViewFromCommand(mode, words[1 + offset], words[2 + offset]);
      } else if (command === "start") {
        if (words.length !== 4 || !words[1] || !words[2]) {
          print("Usage: start <chunk-x|~> <chunk-z|~> <hashset-size>");
          print("Error: int expected");
          return;
        }
        if (state.viewLoading) {
          print("search is currently running.Please wait for results before starting another search!");
          return;
        }
        let x, z, hashsetSize;
        try {
          x = parseStartCoordinate(words[1], state.centerX);
          z = parseStartCoordinate(words[2], state.centerZ);
          hashsetSize = parseStrictInteger(words[3]);
        } catch (error) {
          print("Usage: start <chunk-x|~> <chunk-z|~> <hashset-size>");
          print(`Error: ${error.message}`);
          return;
        }
        if (hashsetSize <= 0 || (hashsetSize & (hashsetSize - 1)) !== 0) {
          print("Usage: start <chunk-x|~> <chunk-z|~> <hashset-size>");
          print("Error: value needs to be a power of two");
          return;
        }
        state.startingChunk = { x, z };
        state.hashsetSize = hashsetSize;
        state.route = scheduler.toRoute(state.timings);
        requestView();
      } else if (command === "target") {
        if (words.length < 3) {
          print("Usage: target <chunk-x> <chunk-z> [start-timing ['details']]");
          print("Error: int expected");
          return;
        }
        if (words.length > 5 || words[3] === "details" ||
            (words[4] && words[4] !== "details")) {
          print("Usage: target <chunk-x> <chunk-z> [start-timing ['details']]");
          print("Error: Unexpected argument");
          return;
        }
        let x, z, startTiming;
        try {
          x = parseStrictInteger(words[1]);
          z = parseStrictInteger(words[2]);
          startTiming = words[3] ? parseStrictInteger(words[3]) : 0;
        } catch (error) {
          print("Usage: target <chunk-x> <chunk-z> [start-timing ['details']]");
          print(`Error: ${error.message}`);
          return;
        }
        const details = words[4] === "details";
        const start = state.startingChunk;
        if (!start) {
          print("Starting position not set.");
          return;
        }
        if (start.x !== x && start.z !== z) {
          print("Target needs to be either on the same x or z coordinate as the starting position.");
          return;
        }
        if (start.x === x && start.z === z) {
          print("Start and target are the same chunk");
          return;
        }
        const hasStartTiming = words.length >= 4;
        const schedule = scheduler.schedule(start, { x, z }, state.hashsetSize,
          state.timings, hasStartTiming ? startTiming : undefined, details);
        if (!schedule) {
          print("No valid schedule found");
        } else if (hasStartTiming) {
          for (const event of schedule.events) print(event);
        } else {
          print("Flying machine schedule:");
          for (const window of schedule.windows) print(window.format);
        }
      } else if (command === "timings") {
        try {
          state.timings = scheduler.parseTimings(words.slice(1));
          state.route = scheduler.toRoute(state.timings);
          if (state.startingChunk) requestView();
        } catch (error) {
          print("Usage: timings [TRIGGER]...");
          print("    TRIGGER: trigger <name> <LINEAR_OFFSET> [DELAY | PROTECT | FM]...");
          print("    DELAY:  <gametick-duration>");
          print("    PROTECT: protect <gametick-duration>");
          print("    FM: fm <LINEAR_OFFSET>");
          print("    LINEAR_OFFSET: <gameticks-per-chunk>c+<gametick-offset> | <gametick_offset>");
          print(`Error: ${error.message}`);
        }
      } else if (command === "boop") {
        print("You try to boop the end gateway.");
        print("The end gateway boops back.");
        print("You find yourself in a remote, desolate place.");
      } else if (command === "clear") {
        print("~clear~");
      } else {
        print(`${command}: unknown command`);
      }
    } catch (error) {
      print(`Error: ${error.message}`);
    }
  }

  if (worker) worker.onmessage = ({ data: message }) => {
    if (message.requestId !== state.requestId) return;
    if (message.type === "error") {
      print(`Error: worker ${message.message}`);
      state.responseReceived = false;
      return;
    }
    if (message.type === "tile") {
      state.responseReceived = true;
      const displayTile = { ...message,
        terrain: new Int16Array(message.terrain),
        reachable: new Uint8ClampedArray(message.reachable),
      };
      state.terrainTiles.push(displayTile);
      if (state.preserveViewWhileLoading) state.pendingTiles.push(displayTile);
      drawSoon();
      return;
    }
    if (message.type !== "view") return;
    state.responseReceived = true;
    state.viewLoading = false;
    if (state.preserveViewWhileLoading) {
      state.terrainTiles = state.pendingTiles;
      state.pendingTiles = null;
      state.preserveViewWhileLoading = false;
    }
    state.candidates = message.candidates;
    draw();
  };

  if (worker) worker.onerror = (error) => {
    print(`Error: worker ${error.message || error}`);
    state.responseReceived = false;
    state.fallbackStarted = false;
    const currentRequest = state.requestId;
    const area = visibleArea();
    window.setTimeout(() => {
      renderViewOnMainThread(currentRequest, area);
    }, 0);
  };

  function resize() {
    /* clientWidth is the rendered CSS size. scrollWidth is retained for the
     * original fixed-canvas layout and the window fallback covers detached
     * canvases used by embedding pages and test harnesses. */
    canvas.width = canvas.clientWidth || canvas.scrollWidth || window.innerWidth;
    canvas.height = canvas.clientHeight || canvas.scrollHeight || window.innerHeight;
    draw();
    requestView();
  }

  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    const oldScale = state.scale;
    const nextScale = clamp(event.deltaY < 0 ? oldScale * 2 : oldScale / 2, 1, 128);
    if (nextScale === oldScale) return;
    const cursorX = event.pageX - canvas.width / 2;
    const cursorZ = event.pageY - canvas.height / 2;
    const worldX = state.centerX + cursorX / oldScale;
    const worldZ = state.centerZ + cursorZ / oldScale;
    state.scale = nextScale;
    setMapCenter(worldX - cursorX / nextScale, worldZ - cursorZ / nextScale);
    requestView();
  }, { passive: false });

  canvas.addEventListener("mousedown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    state.drag = { x: event.pageX, y: event.pageY };
  });
  document.addEventListener("mousemove", (event) => {
    if (!state.drag) return;
    event.preventDefault();
    setMapCenter(
      state.centerX - (event.pageX - state.drag.x) / state.scale,
      state.centerZ - (event.pageY - state.drag.y) / state.scale,
    );
    state.drag = { x: event.pageX, y: event.pageY };
    draw();
    /* Existing tiles are moved immediately by draw(). Once the viewport
     * leaves the prefetched area, start loading its replacement while the
     * pointer is still down; mouse-up remains only a final refresh. */
    if (!state.viewLoading && !containsArea(state.viewArea, visibleArea())) requestView(true);
  });
  document.addEventListener("mouseup", (event) => {
    if (event.button !== 0 || !state.drag) return;
    state.drag = null;
    if (!state.viewLoading && containsArea(state.viewArea, visibleArea())) {
      drawSoon();
      return;
    }
    requestView(true);
  });

  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const command = input.value;
    input.value = "";
    runCommand(command);
  });
  seedForm?.addEventListener("submit", setSeedFromInput);
  teleporter?.addEventListener("submit", teleportFromInputs);
  coordinateGo?.addEventListener("click", teleportFromInputs);
  coordinateMode?.addEventListener("change", syncTpCoordinates);
  relativeCoordinatesOption?.addEventListener("change", draw);
  populatingChunkGatewaysOption?.addEventListener("change", draw);
  blockedChorusOption?.addEventListener("change", requestView);
  closestGatewayDistanceOption?.addEventListener("change", draw);
  seedGatewayFilter?.addEventListener("change", draw);
  coordinateX?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") teleportFromInputs(event);
  });
  coordinateZ?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") teleportFromInputs(event);
  });
  window.addEventListener("resize", resize);

  /* Deliberately expose the small controller surface used by embedding pages
   * and by the deterministic UI smoke test.  The rendering state remains
   * ordinary JavaScript, so it can be inspected and edited without a wasm
   * handle or Emscripten runtime. */
  window.endGatewayFinder = { state, runCommand, requestView, draw };

  print("Welcome to the end gateway search tool!");
  print("Useful commands:");
  print("    seed [numerical-seed]");
  print("    tp [block/chunk] [~]{x} [~]{y}");
  print("    timings [TRIGGER]...");
  print("    start <chunk-x|~> <chunk-z|~> <hashset-size>");
  print("    target <chunk-x> <chunk-z> [gametick-offset ['details']]");
  print("    boop");
  syncSeedInput();
  syncTpCoordinates();
  resize();
})();
