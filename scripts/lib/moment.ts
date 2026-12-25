// Fly a stage without a window to a moment worth looking at.

import { spare, weave } from "~/gallery/autopilot";
import type { Recording } from "~/runtime/replay";
import { type SavedRun, saveRun, unpackRun } from "~/runtime/savedRun";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  type Archetype,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  isPath,
  PATHS,
  type PathId,
  STAGES,
  type StageWindow,
  setGridBounds,
  type World,
} from "~/world";
import { ARSENAL } from "~/world/arsenal";
import { maxHpFor } from "~/world/tuning";

const MAX_GENS = 30_000;
/** Gens for a boss to come in, or to change to the form of its hit points. */
const SETTLE = 260;

/** `<stage>:<moment>`, where a moment is a number of ticks, `choice` (of a
 * path), `halt`, `fight`, `boss`, `boss@<share of its hit points>` or `clear`,
 * the boss's last breath.
 * Before it can stand who flies, as `<hull or path>-<level of the gun>/`. */
const MOMENT =
  /^(?:([a-z]+)-([1-5])\/)?[1-4]:(\d+|choice|halt|fight|clear|boss(@[\d.]+)?)$/;

export const isMoment = (name: string): boolean => {
  const found = MOMENT.exec(name);
  return found !== null && (found[1] ?? "fighter") in ARSENAL;
};

/** The rank that a campaign has reached at each level of the gun. */
const RANK_AT = [2, 3, 4, 4, 5];

/** The run with its pilot grown to this level, on this path if it has one. A
 * hull without one still takes its first path where stage 3 asks. */
const grown = (
  world: World,
  path: PathId | undefined,
  weapon: number,
): World => {
  const level = RANK_AT[weapon - 1];
  const items = world.ships.items.map((s) =>
    s.id === world.controlledShipId
      ? { ...s, level, maxHp: maxHpFor(s.archetype, level) }
      : s,
  );
  return {
    ...world,
    run: world.run && { ...world.run, weapon, path, offer: null },
    ships: { ...world.ships, items },
  };
};

const reached = (when: string, world: World, bossGens: number): boolean => {
  if (when === "choice") return isPath(world.run?.offer?.[0] ?? "");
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
  const [place, who] = name.split("/").toReversed();
  const [stage, moment] = place.split(":");
  const [arm, weapon] = who?.split("-") ?? ["fighter"];
  const path = isPath(arm) ? arm : undefined;
  const [when, share = when === "clear" ? "0.001" : "1"] = moment.split("@");
  const launched = buildRunConfig(
    path ? PATHS[path].hull : (arm as Archetype),
    "normal",
    "stage",
    STAGES[Number(stage) - 1],
  );
  let world = initArcadeWorld(5, launched);
  if (weapon) world = grown(world, path, Number(weapon));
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
