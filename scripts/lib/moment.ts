// Fly a stage without a window to a moment worth looking at.

import type { Kv } from "~/drydock/env";
import { spare, weave } from "~/gallery/autopilot";
import { keepFlight, lastFlightOf } from "~/runtime/lastFlight";
import {
  MARKS,
  type Memory,
  memoryAfter,
  memoryOf,
  NO_MEMORY,
} from "~/runtime/marks";
import type { Recording } from "~/runtime/replay";
import { type SavedRun, saveRun, unpackRun } from "~/runtime/savedRun";
import { chapterOn } from "~/story/relay";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { isFor, isMemo, LINES, type LineId } from "~/ui/lines";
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
/** Gens of the boss that each of these moments waits for. */
const BOSS_IN: Record<string, number> = {
  comes: 0,
  boss: SETTLE,
  mini: SETTLE,
};

/** `<stage>:<moment>`, where a moment is a number of ticks, `<n>c` (cells of the
 * stage flown, as its script and its lines count them, below 0 in the cruise before it), `choice` (of a path), `halt`, `fight`, `landed` (the window stops for the orders), `comes` (the boss's first tick), `boss`,
 * `boss@<share of its hit points>`, `mini` and `mini@<share>` (the mini-boss of the
 * halfway fight), `look` (the eye of stage 3 looks), `look@<share>`
 * (it looks in the fight with the boss) or `clear`, the boss's last breath. `+90`
 * after it flies 90 ticks more. With `!` at the end the pilot falls there for
 * the last time, in a run that began in stage 1.
 * Before it can stand who flies, as `<hull or path>-<level of the gun>/`. */
const MOMENT =
  /^(?:([a-z]+)-([1-5])\/)?[1-4]:(\d+|-?\d+c|choice|halt|fight|landed|comes|clear|(?:boss|mini|look)(@[\d.]+)?)(\+\d+)?!?$/;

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

/** Does the eye look? With a share, only in the fight with the boss. */
const eyeLooks = ({ looks, boss }: World, share: number): boolean =>
  looks !== undefined && (share === 1 || Boolean(boss));

const isLast = ({ boss }: World): boolean => !boss?.mini;
const isClearing = (world: World): boolean =>
  isLast(world) && world.boss?.dying !== undefined;

const reached = (when: string, world: World, bossGens: number): boolean => {
  if (when === "choice") return isPath(world.run?.offer?.[0] ?? "");
  if (when === "halt")
    return world.flip?.phase === "halt" && world.flip.gens > 18;
  if (when === "fight")
    return world.flip?.phase === "fight" && world.flip.gens > 50;
  if (when === "landed") return world.landed !== undefined;
  if (when in BOSS_IN) return bossGens > BOSS_IN[when];
  if (when === "clear") return isClearing(world);
  if (when.endsWith("c")) return -world.scrollY >= Number(when.slice(0, -1));
  return world.age >= Number(when);
};

/** A mini-boss on the way to another moment falls at once. */
const shareAt = (when: string, world: World, share: number): number =>
  when === "mini" || isLast(world) ? share : 0.001;

/** `<hull or path>-<level>/<stage>:<moment>@<share>+<ticks>`, in its parts. */
const parts = (name: string) => {
  const [place, who] = name.replace("!", "").split("/").toReversed();
  const [scene, more = "0"] = place.split("+");
  const [stage, moment] = scene.split(":");
  const [arm, weapon] = who?.split("-") ?? ["fighter"];
  const [when, share = when === "clear" ? "0.001" : "1"] = moment.split("@");
  const path = isPath(arm) ? arm : undefined;
  return {
    stage: STAGES[Number(stage) - 1],
    when,
    share: Number(share),
    more: Number(more),
    hull: path ? PATHS[path].hull : (arm as Archetype),
    path,
    weapon: Number(weapon ?? 0),
  };
};

/** The pilot is gone, and no life is left to come back with. The run began in
 * stage 1, so its results offer the way back to this stage. */
const fallen = ({ world, launched }: SavedRun): SavedRun => ({
  launched: {
    ...launched,
    run: launched.run && { ...launched.run, stage: STAGES[0] },
  },
  world: {
    ...world,
    run: world.run && { ...world.run, lives: 1 },
    ships: {
      ...world.ships,
      items: world.ships.items.filter((s) => s.id !== world.controlledShipId),
    },
  },
});

const fly = (name: string, window: StageWindow): SavedRun => {
  setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H, window);
  const { stage, when, share, more, hull, path, weapon } = parts(name);
  const launched = buildRunConfig(hull, "normal", "stage", stage);
  let world = initArcadeWorld(5, launched);
  if (weapon) world = grown(world, path, weapon);
  let bossGens = 0;
  let left = more;
  let there = false; // it stays true: a halt is over before `+90` is
  for (let i = 0; i < MAX_GENS; i++) {
    there ||=
      when === "look" ? eyeLooks(world, share) : reached(when, world, bossGens);
    if (there && left-- <= 0) return { world, launched };
    if (world.boss && isLast(world) !== (when === "mini")) bossGens++;
    world = weave(spare(world, shareAt(when, world, share)));
  }
  throw new Error(`${name} did not come in ${MAX_GENS} ticks`);
};

export const flyTo = (name: string, window: StageWindow): SavedRun => {
  const run = fly(name, window);
  return name.endsWith("!") ? fallen(run) : run;
};

/** The memos that a pilot has recorded who flew here from the first stage. */
const memosTo = ({ config, scrollY }: World): LineId[] => {
  const { run } = config;
  if (!run) return [];
  const here = STAGES.findIndex((s) => s.name === run.stage?.name);
  return (Object.keys(LINES) as LineId[]).filter((id) => {
    const { stage, when, needs } = LINES[id];
    if (!isMemo(id) || !isFor(id, run.playerArchetype)) return false;
    const asks = needs.some((n) => n !== "dream");
    if (asks || typeof when === "string") return false;
    const past = here - STAGES.indexOf(stage);
    return past > 0 || (past === 0 && "at" in when && when.at < -scrollY);
  });
};

/** Who fell before this run, for a picture of the wreck. */
const LAST = {
  hull: "heavy",
  grown: { playerLevel: 4, weapon: 3, path: undefined, augments: {} },
  stage: STAGES[1],
  won: false,
  memo: "trench-memo-4",
} as const;

/** What a run remembers that had these marks before the moment. `wreck` and
 * `story` are no marks: the run comes after a lost one, or is a chapter. */
export const having = (marks: readonly string[], world?: World): Memory => {
  const own = marks.filter((m) => m !== "wreck" && m !== "story");
  const lost = own.filter((m) => !(m in MARKS));
  if (lost.length) throw new Error(`no such mark: ${lost}`);
  return {
    ...(marks.includes("wreck") ? memoryAfter(LAST) : NO_MEMORY),
    ...(marks.includes("story") && world
      ? memoryOf(chapterOn(world.config.run?.stage))
      : {}),
    marks: Object.fromEntries(own.map((m) => [m, null])),
    memos: world ? memosTo(world) : [],
  };
};

/** Where a recorded run stopped, from its file. */
export const endOf = async (path: string): Promise<SavedRun> => {
  const { end }: Recording = await Bun.file(path).json();
  const run = unpackRun(end);
  if (!run || run.world.run?.over) throw new Error(`${path}: the run is over`);
  return run;
};

type Kept = readonly [key: string, text: string];

/** What `write` puts in the storage: a key and its text. */
const captured = (write: (storage: Kv) => void): Kept => {
  let kept: Kept = ["", ""];
  write({
    getItem: () => null,
    setItem: (key, text) => {
      kept = [key, text];
    },
  });
  return kept;
};

/** The run as the game stores it. */
export const packed = (run: SavedRun): Kept =>
  captured((storage) => saveRun(run, storage));

/** `title!`, or `<hull or path>-<level>/title!`: the title after a loss. */
export const isDream = (name: string): boolean => name.endsWith("title!");

/** The pilot that this title dreams of, as the game stores it. */
export const dreamt = (name: string, window: StageWindow): Kept => {
  const { world } = flyTo(name.replace("title", "3:1"), window);
  const flight = lastFlightOf(world);
  if (!flight) throw new Error(`${name}: nobody flew`);
  return captured((storage) => keepFlight(flight, storage));
};
