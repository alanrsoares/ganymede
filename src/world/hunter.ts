// The night-gaunt that a sigil calls. It carries no gun: it dives on the
// nearest small enemy, tears it, wheels away and dives again. The great ones
// and the bases it leaves to the pilot.

import { inWindow, isMoored, isTarget } from "./forts";
import { scrollSpeed } from "./scroll";
import type { LightCycle, World } from "./types";

/** Gens it stays before it flies home: about 20 seconds. */
export const HUNT_GENS = 1200;
export const GAUNT_NAME = "Night-gaunt";
// The enemy shoots at it, and that is half of its worth to the pilot.
export const GAUNT_HP = 40;
const DIVE_SPEED = 2.4; // cells per gen; a heavy cruises at about 0.6
const HOME_X = 20; // where it waits, beside the pilot
const HOME_Y = -8;

export const isHunter = (s: Pick<LightCycle, "stagePath">): boolean =>
  s.stagePath?.kind === "hunt";

const isPrey = (s: LightCycle, hunter: LightCycle): boolean =>
  s.colorName !== hunter.colorName &&
  s.bodyRadius === undefined &&
  !isMoored(s) &&
  isTarget(s) &&
  inWindow(s.y);

const nearestPrey = (s: LightCycle, world: World): LightCycle | undefined => {
  let best: LightCycle | undefined;
  let near = Number.POSITIVE_INFINITY;
  for (const e of world.ships.items) {
    const d = Math.hypot(e.x - s.x, e.y - s.y);
    if (d >= near || !isPrey(e, s)) continue;
    near = d;
    best = e;
  }
  return best;
};

/** Where it flies next. After a hit it cannot hit again for a moment, so it
 * spends that moment climbing off to one side. */
const goalOf = (s: LightCycle, world: World): { x: number; y: number } => {
  const prey = nearestPrey(s, world);
  if (prey && s.hitCooldown > 0) {
    const side = s.x < prey.x ? -1 : 1;
    return { x: prey.x + side * 34, y: prey.y - 14 };
  }
  if (prey) return prey;
  const pilot = world.ships.items.find((p) => p.id === world.controlledShipId);
  return pilot ? { x: pilot.x + HOME_X, y: pilot.y + HOME_Y } : s;
};

export const huntVelocity = (s: LightCycle, world: World) => {
  const drift = -scrollSpeed(world);
  if ((s.stagePath?.age ?? 0) > HUNT_GENS)
    return { vx: 0, vy: drift - DIVE_SPEED, hx: 0, hy: -1 };
  const goal = goalOf(s, world);
  const dx = goal.x - s.x;
  const dy = goal.y - s.y;
  const d = Math.hypot(dx, dy);
  // Ease in, so it settles at the pilot's side and does not shake there.
  const speed = Math.min(DIVE_SPEED, d * 0.12);
  const [ux, uy] = d > 1 ? [dx / d, dy / d] : [0, -1];
  const face = d > 6 ? [ux, uy] : [0, -1];
  return { vx: ux * speed, vy: uy * speed + drift, hx: face[0], hy: face[1] };
};
