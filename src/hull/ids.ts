// Every hull the renderer can draw: the player classes plus the horrors. The
// two stay separate catalogs so player screens and the drydock never list a
// horror as a flyable class.

import {
  ARTICULATION,
  type ArticulationDef,
  activeAtLevel,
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
  LESSER_LORDS,
} from "./horrors";

export type HullId = ShipClass | HorrorId;
export const HULL_IDS: readonly HullId[] = [...SHIP_CLASSES, ...HORROR_IDS];

export const isHorror = (id: HullId): id is HorrorId => id in HORRORS;

export const hullParts = (id: HullId, level: number): PartDef[] =>
  partsForLevel(isHorror(id) ? HORRORS[id] : RECIPES[id], level);

/** What a moult does to a part: grow it, or cast it off. Unset, it stays. */
export type FormPart = PartDef & { readonly moult?: "sprout" | "shed" };

/** A body at a rank, plus the parts it casts off on the way there. Those bake
 * into the new form's mesh and lie collapsed once the moult is over. */
export const formParts = (id: HullId, level: number): FormPart[] => {
  const parts = hullParts(id, level);
  if (!isHorror(id) || level < 3) return parts;
  const before = level - 2; // TIER_LEVELS are two ranks apart
  return [
    ...parts.map(
      (p): FormPart =>
        activeAtLevel(p, before) ? p : { ...p, moult: "sprout" },
    ),
    ...HORRORS[id]
      .filter((p) => activeAtLevel(p, before) && !activeAtLevel(p, level))
      .map((p): FormPart => ({ ...p, moult: "shed" })),
  ];
};

export const hullArticulation = (id: HullId): ArticulationDef =>
  isHorror(id) ? HORROR_ARTICULATION[id] : ARTICULATION[id];

/** Tiers worth baking, one pass for each form: a small horror has one, and a
 * mini-boss two. */
export const tiersOf = (id: HullId): readonly HullTier[] => {
  if (!isHorror(id) || GREAT_HORRORS.includes(id)) return HULL_TIERS;
  return LESSER_LORDS.includes(id) ? [0, 1] : [0];
};
