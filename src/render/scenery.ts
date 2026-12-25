// Which place the backdrop draws, packed for background.wgsl's `scene` uniform.

import type { Scenery, World } from "~/world";
import { stageTravelled } from "~/world/stage";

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

export interface SceneView {
  readonly id: number;
  /** 0..1 through the stage; the scenery changes as the pilot goes deeper. */
  readonly progress: number;
}

export const sceneOf = (world: World): SceneView => {
  if (world.config.format !== "scroll") return { id: 0, progress: 0 };
  const stage = world.config.run?.stage;
  if (!stage?.scenery) return { id: VOID, progress: 0 };
  return {
    id: SCENERY.indexOf(stage.scenery) + 1,
    progress: Math.min(1, stageTravelled(world) / (stage.length ?? 1)),
  };
};
