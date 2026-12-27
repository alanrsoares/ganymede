// What is left of the pilot when a stage run ends: who flew, in which body, and
// where it ended.

import type { Gear } from "~/hull/gear";
import type { Archetype, StageScript, World } from "~/world";
import { rollShip } from "~/world/factory";
import { growGear } from "~/world/gear";

export interface LastFlight {
  readonly hull: Archetype;
  readonly gear: Gear;
  readonly stage: StageScript;
  readonly won: boolean;
}

/** Null for a run with no stage: the arena has no place to fall in. */
export const lastFlightOf = ({
  config,
  run,
  winner,
}: World): LastFlight | null => {
  const flown = config.run;
  if (!flown?.stage || !run) return null;
  const hull = flown.playerArchetype;
  // The ship itself is gone by now. The run keeps all that had grown on it.
  const [ship] = rollShip(0, 0, 0, 0, run.playerLevel, flown.playerTeam, hull);
  return {
    hull,
    gear: growGear({ ...ship, shield: 0 }, run, 0),
    stage: flown.stage,
    won: winner !== null,
  };
};
