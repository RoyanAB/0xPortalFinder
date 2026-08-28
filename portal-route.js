/* Exact high-level reconstruction of fm_scheduler's route traversal. */
(function (root) {
  "use strict";

  const PERIOD = 900;

  function modulo(value, divisor) {
    return ((value % divisor) + divisor) % divisor;
  }

  function chunkDistance(start, target) {
    if (start.x !== target.x && start.z !== target.z) return null;
    if (start.x === target.x && start.z === target.z) return 0;
    return Math.abs(target.x - start.x) + Math.abs(target.z - start.z);
  }

  /* The scheduler visits one coordinate from each hash bucket crossed by the
   * route. This is the same xor-folding hash used by the reachability map. */
  function hashedCoordinate(bucket, perpendicular, align) {
    const mask = align - 1;
    const perpendicularHash = (perpendicular ^ (perpendicular >> 16)) & mask;
    const combined = (bucket | perpendicularHash) | 0;
    return (bucket | ((combined ^ (combined >> 16)) & mask)) | 0;
  }

  function visit(start, target, align, route, visitor = {}, timingOffset = 0) {
    const distance = chunkDistance(start, target);
    if (distance === null || distance === 0) return false;
    if (align <= 0 || (align & (align - 1)) !== 0)
      throw new Error("alignment needs to be a power of two");

    const horizontal = start.x !== target.x;
    const movementStart = horizontal ? start.x : start.z;
    const movementEnd = horizontal ? target.x : target.z;
    const perpendicular = horizontal ? start.z : start.x;
    const direction = movementEnd > movementStart ? 1 : -1;
    const firstBucket = movementStart & -align;
    const lastBucket = movementEnd & -align;
    const low = Math.min(movementStart, movementEnd);
    const high = Math.max(movementStart, movementEnd);

    for (const trigger of route || []) {
      if (visitor.stop?.()) break;
      const triggerTick = (timingOffset + (trigger.offset | 0) +
        Math.imul(trigger.chunks | 0, distance | 0)) | 0;
      visitor.trigger?.(trigger.name, triggerTick);

      for (const operation of trigger.operations || []) {
        if (visitor.stop?.()) break;
        const operationTick = (triggerTick +
          (operation.delay ?? operation.offset ?? 0)) | 0;
        const chunks = operation.chunks | 0;
        const linearOffset = operation.coordinate | 0;
        const duration = operation.duration | 0;

        /* The packed native record has no operation tag. A zero linear
         * coefficient is a protection, even when it came from `fm <constant>`.
         * This oddity is observable and is intentionally retained. */
        if (chunks === 0) {
          visitor.protect?.(trigger.name, operationTick, duration);
          continue;
        }

        visitor.fmStart?.(trigger.name, operationTick, start.x, start.z);
        for (let bucket = firstBucket;; bucket += direction * align) {
          if (visitor.stop?.()) break;
          const coordinate = hashedCoordinate(bucket, perpendicular, align);
          if (coordinate >= low && coordinate <= high) {
            const x = horizontal ? coordinate : start.x;
            const z = horizontal ? start.z : coordinate;
            const tick = (operationTick + linearOffset +
              Math.imul(Math.imul(chunks, direction), (coordinate - movementStart) | 0)) | 0;
            visitor.fm?.(trigger.name, tick, duration, x, z);
          }
          if (bucket === lastBucket) break;
        }
      }
    }
    return true;
  }

  function clearRange(bits, first, last) {
    first = modulo(first, PERIOD);
    last = modulo(last, PERIOD);
    if (first <= last) {
      for (let tick = first; tick <= last; ++tick) bits[tick] = false;
    } else {
      for (let tick = first; tick < PERIOD; ++tick) bits[tick] = false;
      for (let tick = 0; tick <= last; ++tick) bits[tick] = false;
    }
  }

  function clearProtection(bits, tick, duration, flyingMachine) {
    if (duration <= 0) return;
    if (flyingMachine && duration > PERIOD - 1) {
      bits.fill(false);
      return;
    }
    const first = PERIOD - (((duration + tick - 1) | 0) % PERIOD);
    const last = PERIOD - ((tick | 0) % PERIOD);
    clearRange(bits, first, last);
  }

  function timingBits(start, target, align, route) {
    const bits = new Array(PERIOD).fill(true);
    const valid = visit(start, target, align, route, {
      protect(name, tick, duration) {
        clearProtection(bits, tick, duration, false);
      },
      fm(name, tick, duration) {
        clearProtection(bits, tick, duration, true);
      },
      stop() {
        return !bits.some(Boolean);
      },
    });
    return valid ? bits : null;
  }

  function timingWindows(start, target, align, route) {
    const bits = timingBits(start, target, align, route);
    if (!bits) return null;
    if (!bits.some(Boolean)) return null;
    let firstTransition = -1;
    for (let tick = 0; tick < PERIOD; ++tick) {
      if (bits[tick] !== bits[0]) {
        firstTransition = tick;
        break;
      }
    }
    const first = firstTransition < 0 ? 0 : firstTransition;
    const windows = [];
    let begin = first;
    let good = bits[first];
    let size = 1;
    for (let traversed = 1; traversed <= PERIOD; ++traversed) {
      const tick = (first + traversed) % PERIOD;
      if (traversed === PERIOD || bits[tick] !== good) {
        windows.push({ good, start: begin, end: modulo(begin + size - 1, PERIOD), size });
        if (traversed === PERIOD) break;
        begin = tick;
        good = bits[tick];
        size = 1;
      } else {
        ++size;
      }
    }
    return windows;
  }

  function available(start, target, align, route) {
    const bits = timingBits(start, target, align, route);
    return bits ? bits.some(Boolean) : false;
  }

  root.PortalRoute = {
    PERIOD,
    modulo,
    chunkDistance,
    hashedCoordinate,
    visit,
    timingBits,
    timingWindows,
    available,
  };
})(typeof self === "undefined" ? globalThis : self);
