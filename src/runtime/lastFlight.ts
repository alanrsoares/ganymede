// What is left of the pilot when a stage run ends: who flew, in which body, and
// where it ended. The last one is kept, and the title dreams of it until a win.

import { type Kv, kv } from "~/drydock/env";
import type { Gear } from "~/hull/gear";
import {
  ARCHETYPES,
  type Archetype,
  isPath,
  MAX_LEVEL,
  MAX_WEAPON,
  PATHS,
  type RunState,
  STAGES,
  type StageScript,
  type World,
} from "~/world";
import { rollShip } from "~/world/factory";
import { growGear } from "~/world/gear";

/** What a run had grown on its hull. */
export type Grown = Pick<
  RunState,
  "playerLevel" | "weapon" | "path" | "augments"
>;

export interface LastFlight {
  readonly hull: Archetype;
  readonly grown: Grown;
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
  const { playerLevel, weapon, path, augments } = run;
  return {
    hull: flown.playerArchetype,
    grown: { playerLevel, weapon, path, augments },
    stage: flown.stage,
    won: winner !== null,
  };
};

/** The ship itself is gone when a run is lost, so its body comes from the run. */
export const gearOf = ({ hull, grown }: LastFlight): Gear => {
  const [ship] = rollShip(0, 0, 0, 0, grown.playerLevel, undefined, hull);
  return growGear({ ...ship, shield: 0 }, grown, 0);
};

const KEY = "ganymede.last-flight.v1";

/** A full or closed storage costs the dream, and not the game. */
export const keepFlight = (flight: LastFlight, storage: Kv = kv): void => {
  try {
    const kept = { ...flight, stage: flight.stage.name };
    storage.setItem(KEY, JSON.stringify(kept));
  } catch {}
};

const isLevel = (n: unknown, most = 99): boolean =>
  Number.isInteger(n) && Number(n) > 0 && Number(n) <= most;

const isGrown = (
  { playerLevel, weapon = 1, path, augments }: Partial<Grown>,
  hull: Archetype,
): boolean =>
  isLevel(playerLevel, MAX_LEVEL) &&
  isLevel(weapon, MAX_WEAPON) &&
  (path === undefined || (isPath(path) && PATHS[path].hull === hull)) &&
  typeof augments === "object" &&
  Object.values(augments).every((n) => isLevel(n));

/** The pilot who fell in the last stage run; null after a win, or if the record
 * does not read. */
export const lostFlight = (storage: Kv = kv): LastFlight | null => {
  try {
    const raw = JSON.parse(storage.getItem(KEY) ?? "null");
    const stage = STAGES.find((s) => s.name === raw?.stage);
    const reads =
      ARCHETYPES.includes(raw?.hull) && isGrown(raw.grown, raw.hull);
    return stage && reads && !raw.won ? { ...raw, stage } : null;
  } catch {
    return null;
  }
};
