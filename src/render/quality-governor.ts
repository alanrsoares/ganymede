// The adaptive half of graphics quality: watch frame times, say when the tier
// should move. Pure and clock-free — it counts frames, so a test can drive it
// with a literal array of deltas and the result is deterministic.
//
// Three rules keep it from oscillating, which is the only failure mode that
// matters (a tier that flaps is worse than one that is merely wrong):
//   1. Asymmetry — demoting needs ~0.75s of slow, promoting needs ~5s of fast.
//   2. A settle window after every move, so the re-allocation hitch that a
//      tier change itself causes can't immediately trigger the next one.
//   3. A promotion penalty that doubles each time a promotion is undone, so
//      a machine sitting on the boundary converges instead of yo-yoing.

export type QualityVerdict = "up" | "down" | "hold";

export interface GovernorOpts {
  /** Smoothed frame time above this is "too slow". Default 22ms (~45fps):
   *  clear of a 48 or 50Hz screen, where a perfect frame is 20 to 21ms. */
  downMs?: number;
  /** Smoothed frame time below this is "we have headroom". Default 11.5ms. */
  upMs?: number;
  /** EMA weight of each new sample. Default 0.1 (~30-frame memory). */
  alpha?: number;
  /** Frames ignored after a tier change. Default 45. */
  settleFrames?: number;
  /** Consecutive slow frames before demoting. Default 45 (~0.75s). */
  downFrames?: number;
  /** Consecutive fast frames before promoting. Default 300 (~5s). */
  upFrames?: number;
  /** Consecutive frames that are not slow before trying to win back a lost
   *  tier. A 50 or 60Hz screen never shows `upMs`. Default 1200 (~20s). */
  probeFrames?: number;
  /** Samples above this (ms) are hitches — tab switch, GC — and are dropped. */
  hitchMs?: number;
  /** Ceiling on the doubling promotion penalty. Default 8. */
  maxPenalty?: number;
}

export interface Governor {
  /** Feed one frame's delta in ms. Only call it for frames actually rendered.
   *  `belowStart` says the tier is under the one the session opened on, and
   *  `pacedMs` how far apart a frame limit holds the frames (0 with none). */
  sample(dtMs: number, belowStart?: boolean, pacedMs?: number): QualityVerdict;
  /** Restart the window. Call after any tier change, manual or automatic. */
  settle(): void;
  /** The smoothed frame time, for the settings readout. NaN before warm-up. */
  frameMs(): number;
}

/** A limit puts the frames far apart by design. Slow is then as far past the
 * limit as `downMs` is past a 60Hz screen. */
const slowAbove = (downMs: number, pacedMs: number): number =>
  Math.max(downMs, pacedMs * (downMs / (1000 / 60)));

export const createGovernor = (opts: GovernorOpts = {}): Governor => {
  const {
    downMs = 22,
    upMs = 11.5,
    alpha = 0.1,
    settleFrames = 45,
    downFrames = 45,
    upFrames = 300,
    probeFrames = 1200,
    hitchMs = 250,
    maxPenalty = 8,
  } = opts;

  let ema = Number.NaN;
  let settling = settleFrames;
  // Frames in a row: slow ones, fast ones, and ones that were not slow.
  let [slow, fast, steady] = [0, 0, 0];
  // Doubles whenever a promotion is followed by a demotion — the machine sits
  // on the boundary, so make the next promotion progressively harder to earn.
  let penalty = 1;
  let lastMoveWasUp = false;

  const settle = () => {
    settling = settleFrames;
    slow = 0;
    fast = 0;
    steady = 0;
  };

  const verdictFor = (belowStart: boolean): QualityVerdict => {
    if (slow >= downFrames) return "down";
    if (fast >= upFrames * penalty) return "up";
    if (belowStart && steady >= probeFrames * penalty) return "up";
    return "hold";
  };

  // Record a move. A promotion that gets undone doubles the price of the next
  // one, so a machine sitting on the boundary converges instead of yo-yoing.
  const commit = (verdict: "up" | "down") => {
    if (verdict === "down" && lastMoveWasUp) {
      penalty = Math.min(maxPenalty, penalty * 2);
    }
    lastMoveWasUp = verdict === "up";
    settle();
  };

  /**
   * Fold one delta into the EMA. False means the sample can't be judged on:
   * a hitch or a bogus dt (dropped outright), or the settle window still
   * running (counted toward the average, but not toward a verdict).
   */
  const accept = (dtMs: number): boolean => {
    if (!(dtMs > 0) || dtMs > hitchMs) return false;
    ema = Number.isNaN(ema) ? dtMs : ema + (dtMs - ema) * alpha;
    if (settling > 0) {
      settling--;
      return false;
    }
    return true;
  };

  return {
    settle,
    frameMs: () => ema,
    sample: (dtMs, belowStart = false, pacedMs = 0) => {
      if (!accept(dtMs)) return "hold";
      const slowMs = slowAbove(downMs, pacedMs);
      slow = ema > slowMs ? slow + 1 : 0;
      fast = ema < upMs ? fast + 1 : 0;
      steady = ema > slowMs ? 0 : steady + 1;

      const verdict = verdictFor(belowStart);
      if (verdict !== "hold") commit(verdict);
      return verdict;
    },
  };
};
