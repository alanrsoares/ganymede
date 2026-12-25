// Callers: a creature that hangs in a seal and sings. It never fires. The seal
// lights one point at a time; when all seven burn, what it called comes through
// it. A dead caller calls nothing.

import type { LightCycle } from "./types";

/** Lights on a seal, one for each point of its star. */
export const RITE_LIGHTS = 7;
/** Gens from the caller's entry to the last light: it flies in for the first
 * 80, and then about a second for each light. */
export const RITE_GENS = 500;
export const RITE_ENTRY_GENS = 80;

/** Gens a called thing stays, once it is in place, before it peels off. */
export const CALLED_HOLD_GENS = 420;

/** How much of the rite is done, 0..1. 0 for a ship that calls nothing. */
export const riteShare = (s: LightCycle): number => {
  if (!s.calls || !s.stagePath) return 0;
  const sung = s.stagePath.age - RITE_ENTRY_GENS;
  return Math.min(1, Math.max(0, sung / (RITE_GENS - RITE_ENTRY_GENS)));
};
