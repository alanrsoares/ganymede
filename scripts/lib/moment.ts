// Fly a stage without a window to a moment worth looking at.

import { spare, weave } from "~/gallery/autopilot";
import type { Recording } from "~/runtime/replay";
import { type SavedRun, saveRun, unpackRun } from "~/runtime/savedRun";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  STAGES,
  type StageWindow,
  setGridBounds,
  type World,
} from "~/world";

const MAX_GENS = 30_000;
/** Gens for a boss to come in, or to change to the form of its hit points. */
const SETTLE = 260;

/** `<stage>:<moment>`, where a moment is a number of ticks, `halt`, `fight`,
 * `boss`, `boss@<share of its hit points>` or `clear`, the boss's last breath. */
export const isMoment = (name: string): boolean =>
  /^[1-4]:(\d+|halt|fight|clear|boss(@[\d.]+)?)$/.test(name);

const reached = (when: string, world: World, bossGens: number): boolean => {
  if (when === "halt")
    return world.flip?.phase === "halt" && world.flip.gens > 18;
  if (when === "fight")
    return world.flip?.phase === "fight" && world.flip.gens > 50;
  if (when === "boss") return bossGens > SETTLE;
  if (when === "clear") return world.boss?.dying !== undefined;
  return world.age >= Number(when);
};

export const flyTo = (name: string, window: StageWindow): SavedRun => {
  setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H, window);
  const [stage, moment] = name.split(":");
  const [when, share = when === "clear" ? "0.001" : "1"] = moment.split("@");
  const launched = buildRunConfig(
    "fighter",
    "normal",
    "stage",
    STAGES[Number(stage) - 1],
  );
  let world = initArcadeWorld(5, launched);
  let bossGens = 0;
  for (let i = 0; i < MAX_GENS; i++) {
    if (reached(when, world, bossGens)) return { world, launched };
    if (world.boss) bossGens++;
    world = weave(spare(world, Number(share)));
  }
  throw new Error(`${name} did not come in ${MAX_GENS} ticks`);
};

/** Where a recorded run stopped, from its file. */
export const endOf = async (path: string): Promise<SavedRun> => {
  const { end }: Recording = await Bun.file(path).json();
  const run = unpackRun(end);
  if (!run || run.world.run?.over) throw new Error(`${path}: the run is over`);
  return run;
};

/** The run as the game stores it: a key and its text. */
export const packed = (run: SavedRun): readonly [string, string] => {
  let kept: readonly [string, string] = ["", ""];
  saveRun(run, {
    getItem: () => null,
    setItem: (key: string, text: string) => {
      kept = [key, text];
    },
  } as unknown as Parameters<typeof saveRun>[1]);
  return kept;
};
