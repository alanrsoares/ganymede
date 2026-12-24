// Every hull the renderer can draw: the player classes plus the horrors. The
// two stay separate catalogs so player screens and the drydock never list a
// horror as a flyable class.

import {
  ARTICULATION,
  type ArticulationDef,
  HULL_TIERS,
  type HullTier,
  type PartDef,
  partsForLevel,
  RECIPES,
  SHIP_CLASSES,
  type ShipClass,
} from "./catalog";
import {
  GREAT_HORRORS,
  HORROR_ARTICULATION,
  HORROR_IDS,
  HORRORS,
  type HorrorId,
} from "./horrors";

export type HullId = ShipClass | HorrorId;
export const HULL_IDS: readonly HullId[] = [...SHIP_CLASSES, ...HORROR_IDS];

export const isHorror = (id: HullId): id is HorrorId => id in HORRORS;

export const hullParts = (id: HullId, level: number): PartDef[] =>
  partsForLevel(isHorror(id) ? HORRORS[id] : RECIPES[id], level);

export const hullArticulation = (id: HullId): ArticulationDef =>
  isHorror(id) ? HORROR_ARTICULATION[id] : ARTICULATION[id];

/** Tiers worth baking: a lesser horror has one form, so it gets one pass. */
export const tiersOf = (id: HullId): readonly HullTier[] =>
  isHorror(id) && !GREAT_HORRORS.includes(id) ? [0] : HULL_TIERS;
