// Which place the backdrop draws, packed for background.wgsl's `scene` uniform.

import { clamp01 } from "~/engine/physics";
import { doorComes, isZero, ZERO_DOOR } from "~/story/zero";
import { ARENA, type Scenery, type World } from "~/world";
import { DOOR, doorOf, iceOf } from "~/world/breath";
import { columnFill } from "~/world/court";
import { GAZE } from "~/world/gaze";
import { SCROLL_FIELD_W } from "~/world/scroll";
import { stageTravelled } from "~/world/stage";
import { MOULT_GENS } from "~/world/tuning";

/** Order is the shader's scene id, offset by one: 0 is the open field, with
 * Ganymede under it. */
export const SCENERY: readonly Scenery[] = [
  "boneyard",
  "trench",
  "womb",
  "court",
];

/** A corridor with no place of its own: the gallery hangs its exhibits there. */
const VOID = SCENERY.length + 1;

/** The clean ice of chapter 0. */
export const FIRST_ICE = VOID + 1;

export interface Place {
  readonly id: number;
  /** 0..1 through the stage; the scenery changes as the pilot goes deeper. */
  readonly progress: number;
}

/** The house at the bottom of the trench, in world pixels and radians. In chapter
 * 0 it is the door of light, and `open` is how far that has come. */
export interface HouseView {
  /** The middle of its door. */
  readonly x: number;
  readonly y: number;
  readonly open: number;
  readonly lane: number;
  readonly glare: number;
}

/** What the background draws: the place, what its boss does to it, and how its
 * water moves. Each place looks at its own part. */
export interface SceneView extends Place {
  /** `maskOf`. */
  readonly mask: number;
  /** How full the glyph columns stand on the left and on the right, 0..1. */
  readonly columns: readonly [left: number, right: number];
  /** `eyesOf`. */
  readonly eyes: number;
  /** `gazeOf`, in world pixels, for the womb. */
  readonly gaze: readonly [x: number, looks: number];
  /** `iceOf`, for the trench. */
  readonly ice: number;
  readonly house: HouseView;
  /** How far the way down to the next place is, 0..1, and how many pixels the
   * camera there is below this one (passage.ts). */
  readonly passage: number;
  readonly onward: number;
}

/** Cells down the window by which a boss that arrives has the place its own. */
const ENTRANCE = [-30, 50] as const;

export const smooth = (t: number): number => t * t * (3 - 2 * t);

/** The mask a boss wears: 0 before it comes, then 1, 2 and 3. It slides from one
 * to the next while the body changes. */
export const maskOf = ({ boss, scrollY }: World): number => {
  if (!boss || boss.mini) return 0;
  const { form = 0, moult = MOULT_GENS, y } = boss.body;
  const [from, to] = ENTRANCE;
  const t = form ? moult / MOULT_GENS : (y - scrollY - from) / (to - from);
  return form + smooth(clamp01(t));
};

export const sceneOf = (world: World): Place => {
  if (world.config.format !== "scroll") return { id: 0, progress: 0 };
  const stage = world.config.run?.stage;
  if (!stage?.scenery) return { id: VOID, progress: 0 };
  const end = stage.length ?? stage.landing?.at ?? 1;
  return {
    id: isZero(world) ? FIRST_ICE : SCENERY.indexOf(stage.scenery) + 1,
    progress: clamp01(stageTravelled(world) / end),
  };
};

const EYE_WAKES_GENS = 150;

/** How far the eye in the wall is from half shut (0) to wide open (1). Only the
 * death of the last lock wakes it. */
const wakeOf = ({ boss, winner, config }: World): number =>
  winner !== null && winner === config.run?.playerTeam
    ? 1
    : smooth(clamp01(((!boss?.mini && boss?.dying) || 0) / EYE_WAKES_GENS));

/** Eyes of the court that are open, 0..3: one after another on the last steps,
 * when the window has let the pilot go. In stage 3, see `wakeOf`. */
export const eyesOf = (world: World): number => {
  const { landing, length, scenery } = world.config.run?.stage ?? {};
  if (scenery === "womb") return wakeOf(world);
  if (scenery !== "court" || !landing || !length) return 0;
  if ((world.landed ?? 0) < landing.gens) return 0;
  const left = length - stageTravelled(world);
  return 3 * clamp01(1 - (left - 60) / (length - landing.at - 80));
};

const EYE_TURNS_GENS = 20;

/** The column that the eye in the wall looks at, and how hard, 0..1. It turns
 * from one to the next. */
export const gazeOf = ({
  looks = [],
}: World): readonly [x: number, looks: number] => {
  let [at, hard] = [looks[0]?.x ?? 0, 0];
  for (const { x, t, warn } of looks) {
    const turn = smooth(clamp01(t / EYE_TURNS_GENS));
    const left = clamp01(1 - (t - warn - GAZE.burn) / GAZE.fade);
    at += (x - at) * turn;
    hard = Math.max(hard, turn * smooth(left));
  }
  return [at, hard];
};

/** Where the door of the house is at the start of the stage, in windows down. */
const FAR_DOWN = 1.45;

/** The house comes up from the deep, and it stands where the Door acts when the
 * window stops there. */
export const houseOf = (world: World, cell: number): HouseView => {
  const x = (SCROLL_FIELD_W / 2 + 0.5) * cell;
  if (isZero(world)) {
    const y = (world.scrollY + ZERO_DOOR.deep * ARENA.h + 0.5) * cell;
    return { x, y, open: smooth(doorComes(world)), lane: 0, glare: 0 };
  }
  const { landing } = world.config.run?.stage ?? {};
  const near = landing ? clamp01(stageTravelled(world) / landing.at) : 1;
  const deep = FAR_DOWN + (DOOR.deep - FAR_DOWN) * smooth(near);
  const door = doorOf(world);
  return {
    x,
    y: (world.scrollY + deep * ARENA.h + 0.5) * cell,
    open: door?.open ?? 0,
    lane: door?.lane ?? 0,
    glare: (door?.glare ?? 0) * cell,
  };
};

const gazeView = (world: World, cell: number): SceneView["gaze"] => {
  const [x, looks] = gazeOf(world);
  return [(x + 0.5) * cell, looks];
};

export const sceneView = (world: World, cell: number): SceneView => ({
  ...sceneOf(world),
  mask: maskOf(world),
  columns: columnFill(world),
  eyes: eyesOf(world),
  gaze: gazeView(world, cell),
  ice: iceOf(world),
  house: houseOf(world, cell),
  passage: 0,
  onward: 0,
});
