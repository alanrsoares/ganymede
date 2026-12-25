// Which place the backdrop draws, packed for background.wgsl's `scene` uniform.

import type { Scenery, World } from "~/world";
import { stageTravelled } from "~/world/stage";

/** Order is the shader's scene id, offset by one: 0 is open space. */
export const SCENERY: readonly Scenery[] = [
  "boneyard",
  "trench",
  "womb",
  "court",
];

export interface SceneView {
  readonly id: number;
  /** 0..1 through the stage; the scenery changes as the pilot goes deeper. */
  readonly progress: number;
}

export const sceneOf = (world: World): SceneView => {
  const stage =
    world.config.format === "scroll" ? world.config.run?.stage : undefined;
  if (!stage?.scenery) return { id: 0, progress: 0 };
  return {
    id: SCENERY.indexOf(stage.scenery) + 1,
    progress: Math.min(1, stageTravelled(world) / (stage.length ?? 1)),
  };
};
