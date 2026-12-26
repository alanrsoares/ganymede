// Which place the backdrop draws, packed for background.wgsl's `scene` uniform.

import { clamp01 } from "~/engine/physics";
import type { Scenery, World } from "~/world";
import { columnFill } from "~/world/court";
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

export interface Place {
  readonly id: number;
  /** 0..1 through the stage; the scenery changes as the pilot goes deeper. */
  readonly progress: number;
}

/** What the background draws: the place, and what its boss does to it. Only the
 * court looks at more than the place. */
export interface SceneView extends Place {
  /** `maskOf`. */
  readonly mask: number;
  /** How full the glyph columns stand on the left and on the right, 0..1. */
  readonly columns: readonly [left: number, right: number];
  /** `eyesOf`. */
  readonly eyes: number;
}

/** Cells down the window by which a boss that arrives has the place its own. */
const ENTRANCE = [-30, 50] as const;

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** The mask a boss wears: 0 before it comes, then 1, 2 and 3. It slides from one
 * to the next while the body changes. */
export const maskOf = ({ boss, scrollY }: World): number => {
  if (!boss) return 0;
  const { form = 0, moult = MOULT_GENS, y } = boss.body;
  const [from, to] = ENTRANCE;
  const t = form ? moult / MOULT_GENS : (y - scrollY - from) / (to - from);
  return form + smooth(clamp01(t));
};

export const sceneOf = (world: World): Place => {
  if (world.config.format !== "scroll") return { id: 0, progress: 0 };
  const stage = world.config.run?.stage;
  if (!stage?.scenery) return { id: VOID, progress: 0 };
  return {
    id: SCENERY.indexOf(stage.scenery) + 1,
    progress: Math.min(1, stageTravelled(world) / (stage.length ?? 1)),
  };
};

const EYE_WAKES_GENS = 150;

/** How far the eye in the wall is from half shut (0) to wide open (1). Only the
 * death of the last lock wakes it. */
const wakeOf = ({ boss, winner, config }: World): number =>
  winner !== null && winner === config.run?.playerTeam
    ? 1
    : smooth(clamp01((boss?.dying ?? 0) / EYE_WAKES_GENS));

/** Eyes of the court that are open, 0..3: one after another on the last steps,
 * when the window has let the pilot go. In stage 3, see `wakeOf`. */
export const eyesOf = (world: World): number => {
  const { landing, length, scenery } = world.config.run?.stage ?? {};
  if (scenery === "womb") return wakeOf(world);
  if (!landing || !length || (world.landed ?? 0) < landing.gens) return 0;
  const left = length - stageTravelled(world);
  return 3 * clamp01(1 - (left - 60) / (length - landing.at - 80));
};

export const sceneView = (world: World): SceneView => ({
  ...sceneOf(world),
  mask: maskOf(world),
  columns: columnFill(world),
  eyes: eyesOf(world),
});
