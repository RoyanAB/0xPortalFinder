/* Readable flying-machine timing model recovered from fm-scheduler.c. */
(function (root) {
  "use strict";

  if (!root.PortalRoute && typeof require === "function") require("./portal-route.js");
  const routeModel = root.PortalRoute;
  const PERIOD = routeModel.PERIOD;

  function modulo(value, divisor) {
    return ((value % divisor) + divisor) % divisor;
  }

  function parseInteger(word) {
    if (!/^[+-]?\d+$/.test(word || "")) throw new Error("int expected");
    const value = Number(word);
    if (!Number.isSafeInteger(value) || value < -2147483648 || value > 2147483647)
      throw new Error("overflow while parsing integer");
    return value;
  }

  function parseLinearOffset(word) {
    const match = /^(\d+)c([+-]\d+)$/.exec(word || "");
    if (match) {
      const chunks = parseInteger(match[1]);
      const offset = parseInteger(match[2]);
      if (chunks <= 0) throw new Error("invalid value");
      return { chunks, offset };
    }
    return { chunks: 0, offset: parseInteger(word) };
  }

  function parseDuration(word) {
    const value = parseInteger(word);
    if (value <= 0) throw new Error("value needs to be > 0");
    return value;
  }

  /* Parse the token stream accepted by the original timings command.  The
   * scheduler stores triggers by name; later declarations replace a trigger
   * with the same name, just as the native linked-list insertion does. */
  function parseTimings(words) {
    const triggers = new Map();
    let index = 0;
    while (index < words.length) {
      if (words[index++] !== "trigger") throw new Error("expected symbolic name");
      const name = words[index++];
      if (!name || /^(trigger|delay|protect|fm)$/.test(name))
        throw new Error("expected symbolic name");
      const trigger = {
        name,
        offset: parseLinearOffset(words[index++]),
        operations: [],
      };
      let delay = 0;
      while (index < words.length && words[index] !== "trigger") {
        const kind = words[index++];
        if (kind === "delay") delay = (delay + parseDuration(words[index++])) | 0;
        else if (kind === "protect") {
          trigger.operations.push({
            type: "protect",
            delay,
            duration: parseDuration(words[index++]),
          });
        } else if (kind === "fm") {
          const timing = parseLinearOffset(words[index++]);
          const duration = parseDuration(words[index++]);
          trigger.operations.push({ type: "fm", delay, timing, duration });
        }
        else throw new Error("Unexpected argument");
        if (!words[index - 1]) throw new Error("expected integer");
      }
      triggers.set(name, trigger);
    }
    if (!triggers.size) throw new Error("string expected");
    return [...triggers.values()];
  }

  function formatEvent(tick, text) {
    const seconds = Math.trunc(tick / 20);
    const remainder = (tick - seconds * 20) * 5;
    const periodTick = tick % PERIOD;
    return `${String(tick).padStart(11)} GT (${String(seconds).padStart(10)}.${String(remainder).padStart(2, "0")} s, ${String(periodTick).padStart(3)} mod 900)${text}`;
  }

  function warningTicks(tick, duration) {
    const warnings = [];
    let warning = tick ? tick + PERIOD - 1 - ((tick - 1) % PERIOD) : 0;
    const end = tick + duration;
    while (warning < end) {
      warnings.push(warning);
      warning += PERIOD;
    }
    return warnings;
  }

  function eventTrace(start, target, align, timings, startTiming = 0, details = false) {
    const lines = [];
    routeModel.visit(start, target, align, toRoute(timings), {
      trigger(name, tick) {
        lines.push(formatEvent(tick, ` Trigger ${name}`));
      },
      protect(name, tick, duration) {
        if (details) lines.push(formatEvent(tick, `    * Protect ${name} begin`));
        for (const warning of warningTicks(tick, duration))
          lines.push(formatEvent(warning, `    ! WARNING: Protection ${name} failed`));
        if (details)
          lines.push(formatEvent(tick + duration, `    * Protect ${name} end`));
      },
      fmStart(name, tick, x, z) {
        if (details)
          lines.push(formatEvent(tick, `    * FM ${name} starts in chunk ${x} ${z}`));
      },
      fm(name, tick, duration, x, z) {
        if (details)
          lines.push(formatEvent(tick, `    * FM ${name} enters chunk ${x} ${z}`));
        for (const warning of warningTicks(tick, duration)) {
          lines.push(formatEvent(warning,
            `    !!! WARNING: Prio-0 Protection of FM ${name} failed in chunk ${x} ${z}`));
        }
        if (details)
          lines.push(formatEvent(tick + duration, `    * FM ${name} leaves chunk ${x} ${z}`));
      },
    }, startTiming);
    return lines;
  }

  function scheduleWindows(start, target, align, timings) {
    const windows = routeModel.timingWindows(start, target, align, toRoute(timings));
    if (!windows) return null;
    return windows.map((window) => ({
      ...window,
      format: `${window.good ? "Good" : "Bad"} window from ${window.start} to ${window.end} (size ${window.size})`,
    }));
  }

  function schedule(start, target, align, timings, startTiming, details) {
    if (startTiming === undefined) {
      const windows = scheduleWindows(start, target, align, timings);
      return windows && { windows };
    }
    return {
      events: eventTrace(start, target, align, timings, startTiming, details),
    };
  }

  /* Shape of each trigger and operation after the original data packer has
   * relocated it for the worker. An operation's zero/nonzero linear chunk
   * coefficient—not its source keyword—selects protection versus FM logic. */
  function toRoute(timings) {
    return (timings || []).map((trigger) => ({
      name: trigger.name,
      chunks: trigger.offset.chunks,
      offset: trigger.offset.offset,
      operations: (trigger.operations || []).map((operation) => ({
        delay: operation.delay,
        chunks: operation.type === "fm" ? operation.timing.chunks : 0,
        coordinate: operation.type === "fm" ? operation.timing.offset : 0,
        duration: operation.duration,
      })),
    }));
  }

  root.PortalScheduler = {
    PERIOD,
    modulo,
    parseLinearOffset,
    parseTimings,
    formatEvent,
    eventTrace,
    scheduleWindows,
    schedule,
    toRoute,
  };
})(typeof self === "undefined" ? globalThis : self);
