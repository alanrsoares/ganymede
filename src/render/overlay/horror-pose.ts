// What a horror's limbs and eyes are doing right now, read off the sim. The
// rig itself plays in ship.wgsl `vsRigged`; this only says how hard to pull.

import type { LightCycle } from "~/world";

export interface HorrorPose {
  dragX: number;
  dragY: number;
  clench: number;
  gaze: number;
}

/** Gens before a shot in which the limbs coil, then the gens they whip open. */
const COIL_GENS = 26;
const WHIP_GENS = 6;
/** Tip radians per cell/gen of body speed, and the most a limb may trail. */
const DRAG = 0.3;
const DRAG_MAX = 0.8;

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** 0 at rest, 1 fully coiled. Starts and ends at 0, so a reload never snaps. */
export const clenchFor = (fireCooldown: number): number => {
  if (fireCooldown <= 0 || fireCooldown >= COIL_GENS) return 0;
  return fireCooldown > WHIP_GENS
    ? smooth((COIL_GENS - fireCooldown) / (COIL_GENS - WHIP_GENS))
    : smooth(fireCooldown / WHIP_GENS);
};

/** `heading` is the drawn game angle, so a spinning body still looks and
 * trails the right way. */
export const horrorPose = (
  s: LightCycle,
  heading: number,
  pilot: LightCycle | undefined,
): HorrorPose => {
  const c = Math.cos(heading);
  const n = Math.sin(heading);
  const local = (x: number, y: number) => [x * c - y * n, x * n + y * c];
  const speed = Math.hypot(s.vx, s.vy);
  const k = -Math.min(DRAG, DRAG_MAX / Math.max(speed, 0.001));
  const [dragX, dragY] = local(s.vx * k, s.vy * k);
  const [gx, gy] = pilot ? local(pilot.x - s.x, pilot.y - s.y) : [0, 1];
  return {
    dragX,
    dragY,
    clench: clenchFor(s.fireCooldown),
    gaze: Math.atan2(gx, gy),
  };
};
