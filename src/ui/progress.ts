// How far the pilot has flown, read from what the game already keeps: the stage
// clears among the feats, the stage boards among the high scores, and where the
// last pilots fell. Story lines that would give a late turn away wait for it.

import { type Kv, keepIds, keptIds, kv } from "~/drydock/env";
import { type HorrorId, LESSER_LORDS } from "~/hull/horrors";
import { lastFall } from "~/runtime/lastFlight";
import { ARCHETYPES, type World } from "~/world";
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

const MET_KEY = "ganymede.met.v1";

/** Keeps which bosses the pilot has met. Call it each frame: it writes one
 * only once. */
export const createMetLog = (storage: Kv = kv) => {
  const met = new Set(keptIds(MET_KEY, storage));
  return ({ boss, config }: World): void => {
    const skin = boss && (boss.mini ?? config.run?.stage?.boss)?.skin;
    if (!skin || met.has(skin)) return;
    met.add(skin);
    keepIds(MET_KEY, met, storage);
  };
};

/** Those who come only with a mini-boss. */
const PEOPLE_OF: Partial<Record<HorrorId, HorrorId>> = {
  deepone: "dagon",
  dancer: "piper",
  bud: "migo",
};

/** What the codex shows. It holds back the commander, the mini-bosses and their
 * people until the pilot has met them. The boss of a stage waits too, or its name
 * would give the story away. */
export const metCreature = (id: HorrorId, storage: Kv = kv): boolean => {
  if (id === "chaos") return metControl(storage);
  const stage = STAGES.findIndex((s) => s.boss?.skin === id);
  if (stage >= 0)
    return (
      stageReached(storage) > stage + 1 || keptIds(MET_KEY, storage).has(id)
    );
  const lord = PEOPLE_OF[id] ?? id;
  return !LESSER_LORDS.includes(lord) || keptIds(MET_KEY, storage).has(lord);
};
