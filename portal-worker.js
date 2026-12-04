/* Structured worker for the readable gateway finder. */
importScripts("portal-route.js", "portal-gateway.js", "portal-core.js");
let activeRequest = 0;
self.onmessage = (event) => {
  const message = event.data || {};
  if (message.type !== "search" && message.type !== "view") return;
  try {
    const requestId = message.requestId;
    activeRequest = requestId;
    const minX = message.minX | 0;
    const minZ = message.minZ | 0;
    const width = message.width | 0;
    const height = message.height | 0;
    if (width <= 0 || height <= 0 || width > 4096 || height > 4096)
      throw new Error("invalid map dimensions");
    if (message.type === "search") {
      const candidates = self.PortalCore.scan(minX, minZ, width, height,
        message.allowBlockedChorus === true);
      if (activeRequest === requestId) self.postMessage({ type: "result", requestId, candidates });
      return;
    }

    const start = message.start ||
      (Number.isFinite(message.startX) && Number.isFinite(message.startZ)
        ? { x: message.startX | 0, z: message.startZ | 0 } : null);
    const route = Array.isArray(message.route) ? message.route : [];
    const align = message.hashsetSize | 0;
    const pathClear = start
      ? (x, z) => self.PortalCore.pathAvailable(start.x, start.z, x, z, route, align)
      : () => false;
    const view = self.PortalCore.renderView(BigInt(message.seed), minX, minZ, width, height,
      message.sampleStep | 0, (tile) => {
        if (activeRequest !== requestId) return;
        self.postMessage({ type: "tile", requestId, ...tile },
          [tile.terrain.buffer, tile.reachable.buffer]);
      }, message.hashsetSize | 0, pathClear,
      message.allowBlockedChorus === true);
    if (activeRequest !== requestId) return;
    self.postMessage({ type: "view", requestId, candidates: view.candidates });
  } catch (error) {
    self.postMessage({ type: "error", requestId: message.requestId,
      message: error instanceof Error ? error.message : String(error) });
  }
};
