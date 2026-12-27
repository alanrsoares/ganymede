// What is left of the pilot when a stage run ends: who flew, in which body, and
// where it ended. The last one is kept. Until a win, the title dreams of it and
// its wreck drifts through the next run (wreck.ts). The lobby says of each hull
// where its last pilot fell.

import { type Kv, kv } from "~/drydock/env";
import type { Gear } from "~/hull/gear";
import { isMemo, type LineId } from "~/ui/lines";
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
  /** What the wreck says: the last memo of the run, or the one that was picked. */
  readonly memo: LineId | null;
}

/** Null for a run with no stage: the arena has no place to fall in. */
export const lastFlightOf = (
  { config, run, winner }: World,
  memo: LineId | null = null,
): LastFlight | null => {
  const flown = config.run;
  if (!flown?.stage || !run) return null;
  const { playerLevel, weapon, path, augments } = run;
  return {
    hull: flown.playerArchetype,
    grown: { playerLevel, weapon, path, augments },
    stage: flown.stage,
    won: winner !== null,
    memo,
  };
};

/** The ship itself is gone when a run is lost, so its body comes from the run. */
export const gearOf = ({ hull, grown }: LastFlight): Gear => {
  const [ship] = rollShip(0, 0, 0, 0, grown.playerLevel, undefined, hull);
  return growGear({ ...ship, shield: 0 }, grown, 0);
};

const KEY = "ganymede.last-flight.v1";

const stageNamed = (name: unknown): StageScript | undefined =>
  STAGES.find((s) => s.name === name);

/** The stage where the last pilot of each hull fell, by its name. The flight of
 * the record comes over the falls before it. */
const keptFalls = (storage: Kv): Partial<Record<Archetype, string>> => {
  try {
    const { falls, hull, stage, won } =
      JSON.parse(storage.getItem(KEY) ?? "null") ?? {};
    return { ...falls, [hull]: won ? undefined : stage };
  } catch {
    return {};
  }
};

/** Where the last pilot of this hull fell; none if that one won. */
export const lastFall = (
  hull: Archetype,
  storage: Kv = kv,
): StageScript | undefined => stageNamed(keptFalls(storage)[hull]);

/** A full or closed storage costs the dream, and not the game. */
export const keepFlight = (flight: LastFlight, storage: Kv = kv): void => {
  try {
    const falls = keptFalls(storage);
    const kept = { ...flight, stage: flight.stage.name, falls };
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

/** The pilot of the last stage run; null if the record does not read. */
export const lastFlight = (storage: Kv = kv): LastFlight | null => {
  try {
    const raw = JSON.parse(storage.getItem(KEY) ?? "null");
    const stage = stageNamed(raw?.stage);
    const reads =
      ARCHETYPES.includes(raw?.hull) && isGrown(raw.grown, raw.hull);
    const memo = isMemo(raw?.memo) ? raw.memo : null;
    if (!stage || !reads) return null;
    return { hull: raw.hull, grown: raw.grown, stage, won: raw.won, memo };
  } catch {
    return null;
  }
};

/** The same, but only one who fell; null after a win. */
export const lostFlight = (storage: Kv = kv): LastFlight | null => {
  const last = lastFlight(storage);
  return last?.won ? null : last;
};
