// How far the pilot has flown, read from what the game already keeps: the stage
// clears among the feats, the stage boards among the high scores, and where the
// last pilots fell. Story lines that would give a late turn away wait for it.

import { type Kv, kv } from "~/drydock/env";
import { lastFall } from "~/runtime/lastFlight";
import { ARCHETYPES } from "~/world";
import { STAGE_THREE, STAGES } from "~/world/stages";
import { earnedFeats } from "./feats";
import { loadScores } from "./highscores";

/** The feat for a clear of each stage, in stage order. */
const CLEAR_FEATS = ["callsign", "lullaby", "last-lock", "radio-silence"];

/** The deepest stage a finished run ended on; 0 before the first one. A board
 * keeps only the best runs, and a fall counts without one. */
const deepestRun = (storage: Kv): number =>
  Math.max(
    0,
    ...Object.entries(loadScores(storage))
      .filter(([board]) => board.startsWith("stage-"))
      .flatMap(([, runs = []]) => runs.map((run) => run.wave)),
    ...ARCHETYPES.map((hull) => {
      const fell = lastFall(hull, storage);
      return fell ? STAGES.indexOf(fell) + 1 : 0;
    }),
  );

/** The number of the furthest stage the pilot has been in. Stage 1 is open. */
export const stageReached = (storage: Kv = kv): number => {
  const earned = earnedFeats(storage);
  const cleared = CLEAR_FEATS.findLastIndex((id) => earned.has(id)) + 1;
  return Math.min(STAGES.length, Math.max(cleared + 1, deepestRun(storage)));
};

/**
 * Whether the pilot has met the last boss. The clear before it does not count:
 * that opens the stage, not the boss.
 */
export const metControl = (storage: Kv = kv): boolean =>
  earnedFeats(storage).has("radio-silence") ||
  deepestRun(storage) >= STAGES.length;

/**
 * Whether the pilot has been where a hull takes one of its two last bodies. No
 * menu shows them or names them before that.
 */
export const metPaths = (storage: Kv = kv): boolean =>
  stageReached(storage) > STAGES.indexOf(STAGE_THREE);
