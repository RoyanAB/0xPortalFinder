const assert = require("assert");

require("../portal-scheduler.js");
const scheduler = globalThis.PortalScheduler;

assert.deepStrictEqual(scheduler.parseLinearOffset("5c+10"), { chunks: 5, offset: 10 });
assert.deepStrictEqual(scheduler.parseLinearOffset("-7"), { chunks: 0, offset: -7 });
assert.throws(() => scheduler.parseLinearOffset("2147483648"),
  /overflow while parsing integer/);

assert.deepStrictEqual(scheduler.parseTimings([
  "trigger", "load", "5c+10", "delay", "20", "protect", "3",
  "delay", "2", "fm", "2c-1", "4",
]), [{
  name: "load", offset: { chunks: 5, offset: 10 }, operations: [
    { type: "protect", delay: 20, duration: 3 },
    { type: "fm", delay: 22, timing: { chunks: 2, offset: -1 }, duration: 4 },
  ],
}]);

assert.deepStrictEqual(scheduler.toRoute(scheduler.parseTimings([
  "trigger", "foo", "0", "delay", "2", "protect", "3",
  "delay", "4", "protect", "5",
])), [{
  name: "foo", chunks: 0, offset: 0, operations: [
    { delay: 2, chunks: 0, coordinate: 0, duration: 3 },
    { delay: 6, chunks: 0, coordinate: 0, duration: 5 },
  ],
}], "delay clauses accumulate and are captured independently per operation");

const start = { x: 10, z: 20 };
const fmPlan = scheduler.parseTimings([
  "trigger", "foo", "5c+10", "fm", "2c-1", "10",
]);

/* Exact output captured by running the original portal-finder.wasm command
 * adapter at commit 3c61d66. This covers the hash-folded +z entry points. */
assert.deepStrictEqual(scheduler.eventTrace(start, { x: 10, z: 100 }, 32,
  fmPlan, 0, true), [
  "        410 GT (        20.50 s, 410 mod 900) Trigger foo",
  "        410 GT (        20.50 s, 410 mod 900)    * FM foo starts in chunk 10 20",
  "        453 GT (        22.65 s, 453 mod 900)    * FM foo enters chunk 10 42",
  "        463 GT (        23.15 s, 463 mod 900)    * FM foo leaves chunk 10 42",
  "        517 GT (        25.85 s, 517 mod 900)    * FM foo enters chunk 10 74",
  "        527 GT (        26.35 s, 527 mod 900)    * FM foo leaves chunk 10 74",
]);
assert.deepStrictEqual(scheduler.scheduleWindows(start, { x: 10, z: 100 }, 32,
  fmPlan).map((window) => window.format), [
  "Bad window from 374 to 383 (size 10)",
  "Good window from 384 to 437 (size 54)",
  "Bad window from 438 to 447 (size 10)",
  "Good window from 448 to 373 (size 826)",
]);

/* Route and command fixture from the 0x53ee71ebe11e demo video. */
const demoPlan = scheduler.parseTimings(
  ("trigger fml 0 delay 1 protect 5 delay 180 protect 5 delay 20 fm 96c-87 234 " +
   "trigger fm2 1800 trigger fmc 24c-12 delay 1 protect 5 delay 180 protect 5 " +
   "delay 20 fm 72c+44 102 trigger chunk 96c+1723 delay 1 protect 5 " +
   "delay 189 protect 154").split(/ +/));
const demoStart = { x: -1647569, z: -3 };
const demoTarget = { x: -1647675, z: -3 };
/* The second `start ... 1024` in the demo replaces the first alignment before
 * this target command. */
assert.deepStrictEqual(scheduler.scheduleWindows(demoStart, demoTarget, 1024,
  demoPlan).map((window) => window.format), [
  "Bad window from 163 to 167 (size 5)",
  "Good window from 168 to 357 (size 190)",
  "Bad window from 358 to 511 (size 154)",
  "Good window from 512 to 552 (size 41)",
  "Bad window from 553 to 823 (size 271)",
  "Good window from 824 to 882 (size 59)",
  "Bad window from 883 to 887 (size 5)",
  "Good window from 888 to 894 (size 7)",
  "Bad window from 895 to 899 (size 5)",
  "Good window from 0 to 162 (size 163)",
]);
assert.deepStrictEqual(scheduler.eventTrace(demoStart, demoTarget, 1024,
  demoPlan, 865, false), [
  "        865 GT (        43.25 s, 865 mod 900) Trigger fml",
  "       2665 GT (       133.25 s, 865 mod 900) Trigger fm2",
  "       3397 GT (       169.85 s, 697 mod 900) Trigger fmc",
  "      12764 GT (       638.20 s, 164 mod 900) Trigger chunk",
]);

assert.deepStrictEqual(scheduler.eventTrace(start, { x: 10, z: -100 }, 32,
  fmPlan, 0, true).filter((line) => line.includes(" enters chunk ")), [
  "        629 GT (        31.45 s, 629 mod 900)    * FM foo enters chunk 10 10",
  "        671 GT (        33.55 s, 671 mod 900)    * FM foo enters chunk 10 -11",
  "        735 GT (        36.75 s, 735 mod 900)    * FM foo enters chunk 10 -43",
  "        799 GT (        39.95 s, 799 mod 900)    * FM foo enters chunk 10 -75",
], "negative-z travel must use the original signed hash folding");
assert.deepStrictEqual(scheduler.eventTrace(start, { x: -100, z: 20 }, 32,
  fmPlan, 0, true).filter((line) => line.includes(" enters chunk ")), [
  "        621 GT (        31.05 s, 621 mod 900)    * FM foo enters chunk -21 20",
  "        685 GT (        34.25 s, 685 mod 900)    * FM foo enters chunk -53 20",
  "        749 GT (        37.45 s, 749 mod 900)    * FM foo enters chunk -85 20",
], "negative-x travel must use the original signed hash folding");

/* A second original oracle fixture covers delay accumulation, a different
 * hash alignment, horizontal movement, and four FM bucket crossings. */
const delayedFm = scheduler.parseTimings([
  "trigger", "foo", "1c+2", "delay", "3", "fm", "2c+4", "5",
]);
assert.deepStrictEqual(scheduler.eventTrace(start, { x: 42, z: 20 }, 8,
  delayedFm, 0, true), [
  "         34 GT (         1.70 s,  34 mod 900) Trigger foo",
  "         37 GT (         1.85 s,  37 mod 900)    * FM foo starts in chunk 10 20",
  "         45 GT (         2.25 s,  45 mod 900)    * FM foo enters chunk 12 20",
  "         50 GT (         2.50 s,  50 mod 900)    * FM foo leaves chunk 12 20",
  "         61 GT (         3.05 s,  61 mod 900)    * FM foo enters chunk 20 20",
  "         66 GT (         3.30 s,  66 mod 900)    * FM foo leaves chunk 20 20",
  "         77 GT (         3.85 s,  77 mod 900)    * FM foo enters chunk 28 20",
  "         82 GT (         4.10 s,  82 mod 900)    * FM foo leaves chunk 28 20",
  "         93 GT (         4.65 s,  93 mod 900)    * FM foo enters chunk 36 20",
  "         98 GT (         4.90 s,  98 mod 900)    * FM foo leaves chunk 36 20",
]);
assert.deepStrictEqual(scheduler.scheduleWindows(start, { x: 42, z: 20 }, 8,
  delayedFm).map((window) => window.format), [
  "Bad window from 803 to 807 (size 5)",
  "Good window from 808 to 818 (size 11)",
  "Bad window from 819 to 823 (size 5)",
  "Good window from 824 to 834 (size 11)",
  "Bad window from 835 to 839 (size 5)",
  "Good window from 840 to 850 (size 11)",
  "Bad window from 851 to 855 (size 5)",
  "Good window from 856 to 802 (size 847)",
]);

/* The packed original operation has no type tag. Consequently `fm` with a
 * constant linear offset follows the protection branch and ignores offset 2. */
const constantFm = scheduler.parseTimings(["trigger", "foo", "0", "fm", "2", "10"]);
assert.deepStrictEqual(scheduler.eventTrace(start, { x: 10, z: 100 }, 32,
  constantFm, 0, true), [
  "          0 GT (         0.00 s,   0 mod 900) Trigger foo",
  "          0 GT (         0.00 s,   0 mod 900)    * Protect foo begin",
  "          0 GT (         0.00 s,   0 mod 900)    ! WARNING: Protection foo failed",
  "         10 GT (         0.50 s,  10 mod 900)    * Protect foo end",
]);
assert.deepStrictEqual(scheduler.scheduleWindows(start, { x: 10, z: 100 }, 32,
  constantFm).map((window) => window.format), [
  "Good window from 1 to 890 (size 890)",
  "Bad window from 891 to 0 (size 10)",
]);

/* Warnings are visible even without details; details adds FM lifecycle lines. */
assert.deepStrictEqual(scheduler.eventTrace(start, { x: 10, z: 100 }, 32,
  fmPlan, 447, false), [
  "        857 GT (        42.85 s, 857 mod 900) Trigger foo",
  "        900 GT (        45.00 s,   0 mod 900)    !!! WARNING: Prio-0 Protection of FM foo failed in chunk 10 42",
]);

const blockingFm = scheduler.parseTimings([
  "trigger", "foo", "0", "fm", "1c+0", "900",
]);
assert.strictEqual(scheduler.scheduleWindows(start, { x: 10, z: 100 }, 32,
  blockingFm), null, "a 900-tick FM crossing has no valid schedule");
const longProtection = scheduler.parseTimings([
  "trigger", "foo", "0", "protect", "901",
]);
assert.deepStrictEqual(scheduler.scheduleWindows(start, { x: 10, z: 100 }, 32,
  longProtection).map((window) => window.format), [
  "Good window from 1 to 899 (size 899)",
  "Bad window from 0 to 0 (size 1)",
], "the original applies its >899 special case only to FM crossings");

const negative = scheduler.parseTimings(["trigger", "foo", "-5", "protect", "3"]);
assert.deepStrictEqual(scheduler.eventTrace({ x: 0, z: 0 }, { x: 0, z: 1 }, 32,
  negative, -2, true), [
  "         -7 GT (         0.-35 s,  -7 mod 900) Trigger foo",
  "         -7 GT (         0.-35 s,  -7 mod 900)    * Protect foo begin",
  "         -4 GT (         0.-20 s,  -4 mod 900)    * Protect foo end",
]);

assert.strictEqual(scheduler.schedule({ x: 10, z: 20 }, { x: 11, z: 21 },
  32, [], undefined), null);
assert.strictEqual(scheduler.schedule({ x: 10, z: 20 }, { x: 10, z: 20 },
  32, [], undefined), null);

console.log("portal-scheduler tests passed");
