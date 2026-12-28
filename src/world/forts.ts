// Enemy bases of a scroll stage: a core fixed to the floor behind a ward, and
// the guns that hold the ward up. Break the guns and the core lies open.

import { isUnder } from "./mini-boss";
import { ARENA, type LightCycle } from "./types";

type Moored = Pick<LightCycle, "stagePath">;
type Warded = Pick<LightCycle, "guards">;

/** Fixed to the floor of the stage: it scrolls with it and is never pushed. */
export const isMoored = (s: Moored): boolean => s.stagePath?.kind === "moored";

/** A core some gun still protects. Nothing hurts it. */
export const isWarded = (s: Warded): boolean => (s.guards?.length ?? 0) > 0;

export const inWindow = (y: number, share = 1): boolean =>
  y >= ARENA.y0 && y <= ARENA.y0 + ARENA.h * share;

/** Worth a shot: open, and for a moored thing also on screen. */
export const isTarget = (s: LightCycle): boolean =>
  !isWarded(s) && !isUnder(s) && (!isMoored(s) || inWindow(s.y));

/** A caller only sings, and a night-gaunt has claws. Guns fall silent once the
 * pilot has them beside or behind, where there is no room left to dodge. */
export const holdsFire = (s: LightCycle): boolean =>
  s.calls !== undefined ||
  s.stagePath?.kind === "hunt" ||
  isWarded(s) ||
  isUnder(s) ||
  s.skin === "dagon" ||
  s.skin === "hound" ||
  s.skin === "piper" ||
  s.skin === "dancer" ||
  s.skin === "migo" ||
  (isMoored(s) && !inWindow(s.y, 0.5));
