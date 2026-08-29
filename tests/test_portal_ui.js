const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

class Element {
  constructor() {
    this.listeners = new Map();
    this.children = [];
    this.parentElement = null;
    this.style = {};
    this.textContent = "";
    this.value = "";
    this.clientWidth = 320;
    this.clientHeight = 240;
    this.scrollWidth = 320;
    this.scrollHeight = 240;
    this.width = 320;
    this.height = 240;
  }
  addEventListener(type, callback) {
    this.listeners.set(type, callback);
  }
  appendChild(child) { this.children.push(child); child.parentElement = this; }
  remove() {
    if (!this.parentElement) return;
    const index = this.parentElement.children.indexOf(this);
    if (index >= 0) this.parentElement.children.splice(index, 1);
    this.parentElement = null;
  }
  dispatch(type, event = {}) {
    this.listeners.get(type)?.(event);
  }
}

const canvas = new Element();
const textWrites = [];
const strokes = [];
const fills = [];
const operations = [];
const pathSegments = [];
let pathStart = null;
const context = {
  fillRect(...args) {
    fills.push([this.fillStyle, ...args]);
    operations.push(["fill", this.fillStyle, ...args]);
  },
  beginPath() { pathStart = null; },
  moveTo(x, y) { pathStart = [x, y]; },
  lineTo(x, y) {
    pathSegments.push([this.strokeStyle, this.lineWidth, ...pathStart, x, y]);
    pathStart = [x, y];
  },
  fillText(text, x, y) { textWrites.push([text, x, y]); },
  createImageData(width, height) {
    return { data: new Uint8ClampedArray(width * height * 4) };
  },
  putImageData() {},
};
Object.defineProperties(context, {
  strokeStyle: { set(value) { this._strokeStyle = value; }, get() { return this._strokeStyle; } },
  lineWidth: { set(value) { this._lineWidth = value; }, get() { return this._lineWidth; } },
});
context.stroke = function () {
  strokes.push([this.strokeStyle, this.lineWidth]);
  operations.push(["stroke", this.strokeStyle, this.lineWidth]);
};
canvas.getContext = () => context;
const output = new Element();
const input = new Element();
const seedForm = new Element();
const seedInput = new Element();
const teleporter = new Element();
const coordinateMode = new Element();
coordinateMode.value = "block";
const coordinateX = new Element();
const coordinateZ = new Element();
const coordinateGo = new Element();
const seedGatewayFilter = new Element();
seedGatewayFilter.checked = true;
const relativeCoordinatesOption = new Element();
relativeCoordinatesOption.checked = false;
const populatingChunkGatewaysOption = new Element();
populatingChunkGatewaysOption.checked = true;
const closestGatewayDistanceOption = new Element();
closestGatewayDistanceOption.checked = false;
const blockedChorusOption = new Element();
blockedChorusOption.checked = false;
const markers = new Element();
const elements = {
  map: canvas, output, input, markers, "seed-form": seedForm, "seed-input": seedInput,
  tp: teleporter,
  "coordinate-mode": coordinateMode,
  "coordinate-x": coordinateX,
  "coordinate-z": coordinateZ,
  "coordinate-go": coordinateGo,
  "show-seed-gateways": seedGatewayFilter,
  "show-relative-coordinates": relativeCoordinatesOption,
  "show-populating-chunk-gateways": populatingChunkGatewaysOption,
  "show-closest-gateway-distance": closestGatewayDistanceOption,
  "allow-blocked-chorus": blockedChorusOption,
};
const documentListeners = new Map();
const windowListeners = new Map();

const contextGlobal = {
  console,
  Math,
  BigInt,
  Int16Array,
  Uint8ClampedArray,
  setTimeout() { return 0; },
  clearTimeout() {},
  innerWidth: 320,
  innerHeight: 240,
  document: {
    getElementById(id) { return elements[id]; },
    createElement() { return new Element(); },
    addEventListener(type, callback) { documentListeners.set(type, callback); },
  },
};
contextGlobal.window = contextGlobal;
contextGlobal.globalThis = contextGlobal;
contextGlobal.addEventListener = (type, callback) => windowListeners.set(type, callback);
contextGlobal.requestAnimationFrame = (callback) => callback();
contextGlobal.Worker = class {
  constructor() { this.onmessage = null; this.onerror = null; }
  postMessage(message) {
    const view = contextGlobal.PortalCore.renderView(
      BigInt(message.seed), message.minX, message.minZ, message.width, message.height,
      message.sampleStep, (tile) => this.onmessage({
        data: { type: "tile", requestId: message.requestId, ...tile },
      }));
    this.onmessage({ data: {
      type: "view", requestId: message.requestId, candidates: view.candidates,
    } });
  }
};

vm.createContext(contextGlobal);
for (const file of ["portal-route.js", "portal-gateway.js", "portal-core.js", "portal-scheduler.js", "portal-finder-ui.js"])
  vm.runInContext(fs.readFileSync(file, "utf8"), contextGlobal, { filename: file });

const app = contextGlobal.endGatewayFinder;
assert.strictEqual(output.textContent,
  "Welcome to the end gateway search tool!\n" +
  "Useful commands:\n" +
  "    seed [numerical-seed]\n" +
  "    tp [block/chunk] [~]{x} [~]{y}\n" +
  "    timings [TRIGGER]...\n" +
  "    start <chunk-x|~> <chunk-z|~> <hashset-size>\n" +
  "    target <chunk-x> <chunk-z> [gametick-offset ['details']]\n" +
  "    boop\n");
assert.ok(app.state.terrainTiles.length > 0);
assert.strictEqual(app.state.scale, 4, "the opening view should use the original zoom");
assert.strictEqual(seedInput.value, "1", "the seed field should start at the active seed");
assert.deepStrictEqual([coordinateX.value, coordinateZ.value], ["0", "0"],
  "the coordinate fields should start at the map center");
seedInput.value = "12";
seedForm.dispatch("submit", { preventDefault() {} });
assert.strictEqual(app.state.seed, 12n, "the seed form should update the active seed");
assert.strictEqual(seedInput.value, "12", "the seed field should follow the active seed");
seedInput.value = "1";
seedForm.dispatch("submit", { preventDefault() {} });
/* The exact opening area is allowed to contain no islands. Exercise the
 * terrain path at the wider test view before checking its pixels. */
app.state.scale = 1;
app.requestView();
assert.ok(app.state.terrainTiles.some((tile) => [...tile.terrain].some(Boolean)));
assert.ok(fills.some(([color]) => color === "rgb(100,100,50)"),
  "the Canvas renderer must paint the yellow population areas");
assert.strictEqual(seedGatewayFilter.checked, true,
  "seed gateway filtering should be enabled by default");
/* The following rendering fixtures use hand-written candidates, so disable
 * the seed filter until the dedicated filter regression below. */
seedGatewayFilter.checked = false;
seedGatewayFilter.dispatch("change");

app.state.scale = 16;
app.state.candidates = [{ x: -24, z: 72, localX: 11, height: 10, localZ: 7, quadrant: 2 }];
app.draw();
app.state.terrainTiles = [{
  minX: 10, minZ: 20, width: 1, height: 1, sampleStep: 1,
  terrain: new Int16Array([1]), reachable: null,
}];
fills.length = 0;
app.draw();
assert.ok(fills.some(([color, x, z, width, height]) =>
  color === "rgb(100,100,50)" && x === 328 && z === 448 &&
  width === 16 && height === 16),
  "a matching chunk must paint its +8,+8 16x16 population area");
app.state.candidates = [{ x: 10, z: 20, localX: 3, height: 8, localZ: 12, quadrant: 3 }];
fills.length = 0;
operations.length = 0;
pathSegments.length = 0;
app.draw();
assert.ok(fills.some(([color, x, z, width, height]) =>
  color === "rgb(100,100,50)" && x === 328 && z === 448 &&
  width === 16 && height === 16),
  "the population area must stay aligned with its matching gateway chunk");
const gridIndex = operations.findIndex(([type, color]) =>
  type === "stroke" && color === "#404080");
const terrainIndex = operations.findIndex(([type, color]) =>
  type === "fill" && color === "rgb(100,100,50)");
assert.ok(gridIndex >= 0 && terrainIndex >= 0 && terrainIndex < gridIndex,
  "chunk grid lines must be rendered over yellow terrain");
const thinVerticalLines = pathSegments
  .filter(([color, width, x1, z1, x2, z2]) =>
    color === "#282850" && width === 1 && x1 === x2 && z1 === 0 && z2 === canvas.height)
  .map(([, , x]) => x);
assert.ok(thinVerticalLines.includes(320), "the source chunk border must be drawn");
assert.ok(thinVerticalLines.includes(336), "the next chunk border must be drawn");
assert.ok(!thinVerticalLines.includes(328),
  "the +8 population offset must not create a half-chunk grid line");
const alignedLabel = markers.children.find((child) => child.className === "map-overlay");
assert.ok(alignedLabel);
assert.strictEqual(alignedLabel.style.left, "320px",
  "gateway text must stay on the chunk's northwest x border");
assert.strictEqual(alignedLabel.style.top, "440px",
  "gateway text must stay on the chunk's northwest z border");
const gatewayIcon = markers.children.find((child) => child.className === "map-gateway-icon");
assert.ok(gatewayIcon);
assert.strictEqual(gatewayIcon.children[0].src,
  "https://minecraft.wiki/images/Ender_Pearl_JE3_BE2.png");
assert.strictEqual(gatewayIcon.style.left, "339px",
  "the ender pearl icon must be centered on the exact gateway X position");
assert.strictEqual(gatewayIcon.style.top, "468px",
  "the ender pearl icon must be centered on the exact gateway Z position");
gatewayIcon.children[0].dispatch("error");
assert.strictEqual(gatewayIcon.children[0].style.display, "none");
assert.strictEqual(gatewayIcon.children[1].textContent, "■");
assert.strictEqual(gatewayIcon.children[1].style.display, "block",
  "an unavailable ender pearl image must fall back to a Unicode square");
app.state.candidates = [{ x: -24, z: 72, localX: 11, height: 10, localZ: 7, quadrant: 2 }];
app.draw();
assert.deepStrictEqual(strokes.slice(-3), [["#282850", 1], ["#303060", 1.5], ["#404080", 2]],
  "grid tiers should keep their fixed colors and widths at zoom level 5");
const gatewayLabel = markers.children.find((child) => child.className === "map-overlay");
assert.ok(gatewayLabel);
assert.strictEqual(gatewayLabel.textContent,
  "-24 72 SW\nGateway: -373 +10 1175");
assert.strictEqual(gatewayLabel.style.left, "-224px");
assert.strictEqual(gatewayLabel.style.top, "1272px");
assert.strictEqual(gatewayLabel.style.transform, "none");
assert.ok(markers.children.some((child) => child.className === "map-marker"),
  "edge coordinate labels must follow grid lines");
fills.length = 0;
pathSegments.length = 0;
gatewayLabel.dispatch("mouseenter");
assert.ok(fills.some(([color, x, z, width, height]) =>
  color === "rgba(160,64,224,0.65)" && x === -216 && z === 1280 &&
  width === 16 && height === 16),
  "hovering gateway text must fill its +8,+8 population area");
assert.deepStrictEqual(
  pathSegments.filter(([color]) => color === "#ffff80"),
  [
    ["#ffff80", 2, -224, 1272, -208, 1272],
    ["#ffff80", 2, -208, 1272, -208, 1288],
    ["#ffff80", 2, -208, 1288, -224, 1288],
    ["#ffff80", 2, -224, 1288, -224, 1272],
  ],
  "hovering gateway text must outline its populating chunk");
gatewayLabel.dispatch("mouseleave");

/* The optional distance overlay uses the closest eligible gateway's exact
 * placement coordinate and draws one Euclidean route plus both Manhattan
 * route orderings. */
app.state.centerX = 0;
app.state.centerZ = 0;
app.state.scale = 16;
app.state.candidates = [
  { x: 4, z: 0, localX: 8, height: 4, localZ: 8, quadrant: 0 },
  { x: 3, z: 2, localX: 8, height: 4, localZ: 8, quadrant: 0 },
];
seedGatewayFilter.checked = false;
pathSegments.length = 0;
textWrites.length = 0;
app.draw();
assert.strictEqual(pathSegments.filter(([color]) => color === "#6010E0E0").length, 0,
  "distance lines should be disabled by default");
closestGatewayDistanceOption.checked = true;
textWrites.length = 0;
closestGatewayDistanceOption.dispatch("change");
assert.deepStrictEqual(
  textWrites.filter(([text]) => text === "68.8" || text === "80")
    .map(([text]) => text),
  ["68.8", "80", "80"],
  "distance lines should be correct");
assert.deepStrictEqual(
  pathSegments.filter(([color]) => color === "#6010E0E0"),
  [["#6010E0E0", 2, 160, 120, 216, 160]],
  "the Euclidean line should end at the Euclidean-closest gateway");
assert.deepStrictEqual(
  pathSegments.filter(([color]) => color === "#40A0E0E0"),
  [
    ["#40A0E0E0", 2, 160, 120, 232, 120],
    ["#40A0E0E0", 2, 232, 120, 232, 128],
    ["#40A0E0E0", 2, 160, 120, 160, 128],
    ["#40A0E0E0", 2, 160, 128, 232, 128],
  ],
  "the Manhattan lines should end at the Manhattan-closest gateway");
closestGatewayDistanceOption.checked = false;
closestGatewayDistanceOption.dispatch("change");

/* The options menu hides RNG candidates that are outside the current seed's
 * possible End terrain. The filter is enabled by default and can be disabled
 * to inspect the unfiltered RNG candidates. */
app.state.seed = 0n;
app.state.candidates = [
  { x: -80, z: -285, localX: 9, height: 8, localZ: 9, quadrant: 0 },
  { x: -40, z: -168, localX: 0, height: 8, localZ: 9, quadrant: 1 },
];
seedGatewayFilter.checked = true;
seedGatewayFilter.dispatch("change");
assert.deepStrictEqual(
  markers.children.filter((child) => child.className === "map-overlay")
    .map((child) => child.textContent),
  ["-40 -168 NE\nGateway: -624 +8 -2679"],
  "seed filtering should hide candidates outside the exact gateway-generation predicate");
seedGatewayFilter.checked = false;
seedGatewayFilter.dispatch("change");
assert.strictEqual(
  markers.children.filter((child) => child.className === "map-overlay").length, 2,
  "disabling the option should restore all RNG candidates");
populatingChunkGatewaysOption.checked = false;
populatingChunkGatewaysOption.dispatch("change");
assert.deepStrictEqual(
  markers.children.filter((child) => child.className === "map-overlay")
    .map((child) => child.textContent),
  ["-40 -168 NE\nGateway: -624 +8 -2679"],
  "disabling NW gateways should hide candidates placed in the populating chunk");
populatingChunkGatewaysOption.checked = true;
populatingChunkGatewaysOption.dispatch("change");
app.state.candidates = [
  { x: -24, z: 72, localX: 11, height: 10, localZ: 7, quadrant: 2,
    chorusBlocks: [{ x: 10, z: 15 }] },
  { x: -40, z: -168, localX: 0, height: 8, localZ: 9, quadrant: 1,
    chorusBlocks: [{ x: 17, z: 15 }] },
];
app.state.scale = 32;
populatingChunkGatewaysOption.checked = false;
populatingChunkGatewaysOption.dispatch("change");
assert.deepStrictEqual(
  markers.children.filter((child) => child.className === "map-overlay")
    .map((child) => child.textContent),
  ["-40 -168 NE\nGateway: -624 +8 -2679\nblock chorus: -623 -2673\n/tp @s -640 ~ -2688"],
  "the NW option should hide candidates with a chorus attempt in the NW chunk");
populatingChunkGatewaysOption.checked = true;
populatingChunkGatewaysOption.dispatch("change");
seedGatewayFilter.checked = true;
app.state.seed = 1n;
app.state.candidates = [{ x: -24, z: 72, localX: 11, height: 10, localZ: 7, quadrant: 2 }];
app.state.scale = 32;
app.draw();
assert.strictEqual(markers.children.find((child) => child.className === "map-overlay").textContent,
  "-24 72 SW\nGateway: -373 +10 1175\n/tp @s -384 ~ 1152");
app.state.candidates = [{ x: -24, z: 72, localX: 11, height: 10, localZ: 7, quadrant: 2,
  chorusBlocks: [{ x: 17, z: 15 }] }];
app.draw();
assert.strictEqual(markers.children.find((child) => child.className === "map-overlay").textContent,
  "-24 72 SW\nGateway: -373 +10 1175\nblock chorus: -367 1167\n/tp @s -384 ~ 1152");
blockedChorusOption.checked = true;
app.draw();
const chorusIcon = markers.children.find((child) => child.className === "map-chorus-icon");
assert.ok(chorusIcon);
assert.strictEqual(chorusIcon.children[0].src,
  "https://minecraft.wiki/images/Chorus_Flower_JE2_BE2.png");
assert.strictEqual(chorusIcon.style.left, "-574px");
assert.strictEqual(chorusIcon.style.top, "2454px");
chorusIcon.children[0].dispatch("error");
assert.strictEqual(chorusIcon.children[1].textContent, "✿");
assert.strictEqual(chorusIcon.children[1].style.display, "block");
blockedChorusOption.checked = false;
app.draw();
assert.strictEqual(markers.children.filter((child) => child.className === "map-chorus-icon").length, 0,
  "chorus icons should disappear when blocked chorus candidates are disabled");
relativeCoordinatesOption.checked = true;
relativeCoordinatesOption.dispatch("change");
assert.strictEqual(markers.children.find((child) => child.className === "map-overlay").textContent,
  "-24 72 SW\nGateway rel: 11 +10 7\nchorus rel: 1 15\n/tp @s -384 ~ 1152");
relativeCoordinatesOption.checked = false;
relativeCoordinatesOption.dispatch("change");
app.state.candidates = [{ x: -24, z: 72, localX: 11, height: 10, localZ: 7, quadrant: 2 }];
const edgeCoordinates = markers.children
  .filter((child) => child.className === "map-marker")
  .map((child) => child.children[1].textContent);
assert.ok(edgeCoordinates.includes("c -5") && edgeCoordinates.includes("c 5"),
  "every visible 80-block major grid line should have a coordinate readout");
app.state.scale = 4;
app.draw();
assert.strictEqual(markers.children.filter((child) => child.className === "map-gateway-icon").length, 1,
  "gateway icons should be visible through zoom level 6");
assert.deepStrictEqual(strokes.slice(-3), [["#282850", 1], ["#303060", 1.5], ["#404080", 2]],
  "level 6 should draw thin 100-block lines beneath 800-block lines");
textWrites.length = 0;
app.state.scale = 2;
app.draw();
assert.strictEqual(textWrites.length, 0, "gateway overlays remain DOM text at every zoom");
assert.strictEqual(markers.children.filter((child) => child.className === "map-overlay").length, 1);
assert.strictEqual(markers.children.filter((child) => child.className === "map-gateway-icon").length, 0,
  "gateway icons should be hidden at zoom levels 7 and 8");
assert.strictEqual(markers.children.find((child) => child.className === "map-overlay").textContent,
  "-24 72 SW", "overview zoom should retain the fixed-size gateway label");

/* The original has eight discrete zoom levels. Major labels thin out in
 * chunk-space while the three grid tiers retain their fixed colors. */
canvas.width = canvas.clientWidth = canvas.scrollWidth = 1600;
canvas.height = canvas.clientHeight = canvas.scrollHeight = 800;
app.state.centerX = 0;
app.state.centerZ = 0;
for (const [scale, major, visibleLines] of [
  [128, 1, 3], [64, 5, 3], [32, 5, 3], [16, 10, 2],
  [8, 50, 2], [4, 50, 2], [2, 100, 1], [1, 100, 1],
]) {
  app.state.scale = scale;
  app.draw();
  const coordinates = [...new Set(markers.children
    .filter((child) => child.className === "map-marker")
    .map((child) => Number(child.children[1].textContent.slice(2))))];
  assert.ok(coordinates.length > 1, `zoom scale ${scale} must label visible major lines`);
  assert.ok(coordinates.every((coordinate) => coordinate % major === 0),
    `zoom scale ${scale} must label only ${major * 16}-block lines`);
  assert.strictEqual(Math.min(...coordinates.filter((coordinate) => coordinate > 0)), major,
    `zoom scale ${scale} must label every major line`);
  assert.strictEqual(
    markers.children.find((child) => child.className === "map-overlay").textContent.split("\n").length,
    visibleLines, `zoom scale ${scale} must use the original gateway detail level`);
  assert.deepStrictEqual(strokes.slice(-3),
    [["#282850", 1], ["#303060", 1.5], ["#404080", 2]]);
}
canvas.width = canvas.clientWidth = canvas.scrollWidth = 320;
canvas.height = canvas.clientHeight = canvas.scrollHeight = 240;

app.state.scale = 16;
app.state.centerX = 1_874_995;
app.draw();
assert.ok(fills.some(([color]) => color === "rgba(64, 112, 192, 0.18)"),
  "the area outside the 30-million-block world border should be blue shaded");
app.state.centerX = 0;

/* Dragging must move existing terrain immediately, before mouse-up requests
 * a replacement view. */
app.state.scale = 4;
app.state.centerX = 0;
app.state.centerZ = 0;
app.state.viewLoading = false;
app.state.viewArea = { minX: -1000, minZ: -1000, width: 2000, height: 2000 };
const operationsBeforeDrag = operations.length;
canvas.dispatch("mousedown", { button: 0, pageX: 100, pageY: 100, preventDefault() {} });
documentListeners.get("mousemove")({ pageX: 108, pageY: 104, preventDefault() {} });
assert.strictEqual(app.state.centerX, -2);
assert.strictEqual(app.state.centerZ, -1);
assert.ok(operations.length > operationsBeforeDrag, "dragging must redraw before mouse-up");
documentListeners.get("mouseup")({ button: 0, pageX: 108, pageY: 104 });
assert.strictEqual(app.state.drag, null);
assert.deepStrictEqual([coordinateX.value, coordinateZ.value], ["-32", "-16"],
  "block coordinates should follow map dragging");

coordinateMode.value = "chunk";
coordinateMode.dispatch("change");
assert.deepStrictEqual([coordinateX.value, coordinateZ.value], ["-2", "-1"],
  "switching coordinate mode should preserve the map center");
coordinateX.value = "30";
coordinateZ.value = "-20";
teleporter.dispatch("submit", { preventDefault() {} });
assert.deepStrictEqual([app.state.centerX, app.state.centerZ], [30, -20],
  "the chunk teleporter should center on the entered coordinates");
assert.deepStrictEqual([coordinateX.value, coordinateZ.value], ["30", "-20"]);
coordinateMode.value = "block";
coordinateMode.dispatch("change");
assert.deepStrictEqual([coordinateX.value, coordinateZ.value], ["480", "-320"],
  "the block teleporter should display the chunk origin");
coordinateX.value = "-321";
coordinateZ.value = "479";
coordinateGo.dispatch("click", { preventDefault() {} });
assert.deepStrictEqual([app.state.centerX, app.state.centerZ], [-21, 29],
  "block coordinates should use Minecraft floor division");
assert.deepStrictEqual([coordinateX.value, coordinateZ.value], ["-336", "464"]);

/* Wheel zoom keeps the world coordinate beneath the cursor stationary and
 * exposes exactly the eight original power-of-two levels. */
app.state.scale = 4;
app.state.centerX = 0;
app.state.centerZ = 0;
canvas.dispatch("wheel", {
  deltaY: -1, pageX: 240, pageY: 180, preventDefault() {},
});
assert.strictEqual(app.state.scale, 8);
assert.strictEqual(app.state.centerX + (240 - canvas.width / 2) / app.state.scale, 20);
assert.strictEqual(app.state.centerZ + (180 - canvas.height / 2) / app.state.scale, 15);
app.state.scale = 1;
app.state.centerX = 0;
app.state.centerZ = 0;
const zoomLevels = [1];
for (let i = 0; i < 7; ++i) {
  canvas.dispatch("wheel", {
    deltaY: -1, pageX: canvas.width / 2, pageY: canvas.height / 2,
    preventDefault() {},
  });
  zoomLevels.push(app.state.scale);
}
assert.deepStrictEqual(zoomLevels, [1, 2, 4, 8, 16, 32, 64, 128]);
canvas.dispatch("wheel", {
  deltaY: -1, pageX: canvas.width / 2, pageY: canvas.height / 2,
  preventDefault() {},
});
assert.strictEqual(app.state.scale, 128, "zoom must clamp at the closest level");

function transcript(command) {
  const before = output.textContent;
  app.runCommand(command);
  return output.textContent.slice(before.length);
}

assert.strictEqual(transcript("seed"), "> seed:\nSeed is 1\n");
assert.strictEqual(transcript("/seed +12suffix"),
  "> seed +12suffix:\nSetting seed to 12\n",
  "the original accepts a leading slash and a signed decimal prefix");
assert.strictEqual(app.state.seed, 12n);
assert.strictEqual(transcript("seed 4 extra"),
  "> seed 4 extra:\nusage: seed [numeric-seed]\n");
assert.strictEqual(app.state.seed, 12n, "invalid seed arity must not change the seed");
assert.strictEqual(transcript("seed nonsense"),
  "> seed nonsense:\nSetting seed to 0\n");
assert.doesNotMatch(output.textContent, /seed 0: \d+\/4096 candidates/);

assert.strictEqual(transcript("tp -1 -17"),
  "> tp -1 -17:\nCentering on chunk -1 -2 (Block -16 -32)\n");
assert.deepStrictEqual([app.state.centerX, app.state.centerZ], [-1, -2]);
assert.strictEqual(transcript("tp chunk ~5 ~-2"),
  "> tp chunk ~5 ~-2:\nCentering on chunk 4 -4 (Block 64 -64)\n");
assert.deepStrictEqual([app.state.centerX, app.state.centerZ], [4, -4]);
assert.strictEqual(transcript("tp chunk 1 2 extra"),
  "> tp chunk 1 2 extra:\nusage: tp [block/chunk] x z\n");
assert.deepStrictEqual([app.state.centerX, app.state.centerZ], [4, -4]);

assert.strictEqual(transcript("boop"),
  "> boop:\n" +
  "You try to boop the end gateway.\n" +
  "The end gateway boops back.\n" +
  "You find yourself in a remote, desolate place.\n");
assert.strictEqual(transcript("wat"), "> wat:\nwat: unknown command\n");

const candidatesBeforeClear = app.state.candidates;
const terrainBeforeClear = app.state.terrainTiles;
app.runCommand("clear");
assert.strictEqual(output.textContent, "", "clear must remove the console transcript");
assert.strictEqual(app.state.candidates, candidatesBeforeClear,
  "clear must not remove plotted gateways");
assert.strictEqual(app.state.terrainTiles, terrainBeforeClear,
  "clear must not remove plotted terrain");

app.state.startingChunk = null;
assert.strictEqual(transcript("target 10 21"),
  "> target 10 21:\nStarting position not set.\n");
assert.strictEqual(transcript("start 10 20 3"),
  "> start 10 20 3:\n" +
  "Usage: start <chunk-x|~> <chunk-z|~> <hashset-size>\n" +
  "Error: value needs to be a power of two\n");
assert.strictEqual(transcript("start 10 20 32"), "> start 10 20 32:\n");
assert.deepStrictEqual([app.state.startingChunk.x, app.state.startingChunk.z], [10, 20]);
assert.strictEqual(transcript("target 10 20"),
  "> target 10 20:\nStart and target are the same chunk\n");
assert.strictEqual(transcript("target +10 +21 +2"),
  "> target +10 +21 +2:\n",
  "supplying a start tick selects the original event-trace mode");
assert.strictEqual(transcript("target 2147483648 21"),
  "> target 2147483648 21:\n" +
  "Usage: target <chunk-x> <chunk-z> [start-timing ['details']]\n" +
  "Error: overflow while parsing integer\n");
assert.strictEqual(transcript("start ~1 ~ 32"),
  "> start ~1 ~ 32:\n" +
  "Usage: start <chunk-x|~> <chunk-z|~> <hashset-size>\n" +
  "Error: int expected\n",
  "start accepts an exact '~' token, not tp-style relative offsets");
assert.strictEqual(transcript("target 11 21"),
  "> target 11 21:\n" +
  "Target needs to be either on the same x or z coordinate as the starting position.\n");
assert.strictEqual(transcript("timings trigger foo 5c+10 protect 3"),
  "> timings trigger foo 5c+10 protect 3:\n",
  "valid timings commands should be silent");
assert.strictEqual(transcript("target 10 21"),
  "> target 10 21:\n" +
  "Flying machine schedule:\n" +
  "Bad window from 883 to 885 (size 3)\n" +
  "Good window from 886 to 882 (size 897)\n");
assert.strictEqual(transcript("target 10 21 0 details"),
  "> target 10 21 0 details:\n" +
  "         15 GT (         0.75 s,  15 mod 900) Trigger foo\n" +
  "         15 GT (         0.75 s,  15 mod 900)    * Protect foo begin\n" +
  "         18 GT (         0.90 s,  18 mod 900)    * Protect foo end\n");

assert.strictEqual(transcript("timings trigger foo 5c+10 fm 2c-1 10"),
  "> timings trigger foo 5c+10 fm 2c-1 10:\n");
assert.strictEqual(transcript("target 10 100 0 details"),
  "> target 10 100 0 details:\n" +
  "        410 GT (        20.50 s, 410 mod 900) Trigger foo\n" +
  "        410 GT (        20.50 s, 410 mod 900)    * FM foo starts in chunk 10 20\n" +
  "        453 GT (        22.65 s, 453 mod 900)    * FM foo enters chunk 10 42\n" +
  "        463 GT (        23.15 s, 463 mod 900)    * FM foo leaves chunk 10 42\n" +
  "        517 GT (        25.85 s, 517 mod 900)    * FM foo enters chunk 10 74\n" +
  "        527 GT (        26.35 s, 527 mod 900)    * FM foo leaves chunk 10 74\n");
assert.strictEqual(transcript("target 10 100"),
  "> target 10 100:\n" +
  "Flying machine schedule:\n" +
  "Bad window from 374 to 383 (size 10)\n" +
  "Good window from 384 to 437 (size 54)\n" +
  "Bad window from 438 to 447 (size 10)\n" +
  "Good window from 448 to 373 (size 826)\n");

console.log("portal-ui tests passed");
