// The imperative shell that drives the pure core: a requestAnimationFrame loop
// with clamped dt, plus a fixed-timestep accumulator. Together they give the
// classic "fixed sim step, variable render" split — the CA + entities advance
// on integer ticks while presentation eases every frame.

/**
 * Converts variable frame dt (seconds) into an integer number of fixed ticks at
 * `getRate()` ticks/sec, carrying the fractional remainder between calls.
 */
export const createAccumulator = (
  getRate: () => number,
): ((dt: number) => number) => {
  let acc = 0;
  return (dt: number): number => {
    acc += dt * getRate();
    const steps = Math.floor(acc);
    acc -= steps;
    return steps;
  };
};

/** A frame this early is on time: the frames of a screen are never even. Under
 * half of one at 144Hz, or a limit would let too many through. */
const SLACK_MS = 3;

/** Says which of the screen's frames to draw, so that they come no more often
 * than one each `interval` ms. 0 is the screen's own rate. */
export function createPacer(): (now: number, interval: number) => boolean {
  let due = 0;
  return (now, interval) => {
    if (interval === 0) return true;
    if (now < due - SLACK_MS) return false;
    // A frame far too late starts the count again, or the next ones bunch.
    due = Math.max(due + interval, now + interval / 2);
    return true;
  };
}

export interface Loop {
  start(): void;
  stop(): void;
}

/**
 * rAF driver. Calls `frame(dt, now)` each animation frame with dt clamped to
 * `maxDt` (seconds) so a backgrounded tab doesn't produce a huge catch-up step.
 * A frame that `interval` (see `createPacer`) passes over adds its time to the
 * next one, so a limit does not slow what `frame` advances.
 */
export function createLoop(
  frame: (dt: number, now: number) => void,
  interval: () => number = () => 0,
  maxDt = 0.1,
): Loop {
  let last = 0;
  let running = false;
  const isDue = createPacer();

  const tick = (now: number) => {
    if (!running) return;
    if (isDue(now, interval())) {
      const dt = Math.min((now - last) / 1000, maxDt);
      last = now;
      frame(dt, now);
    }
    requestAnimationFrame(tick);
  };

  return {
    start() {
      if (running) return;
      running = true;
      last = performance.now();
      requestAnimationFrame(tick);
    },
    stop() {
      running = false;
    },
  };
}
