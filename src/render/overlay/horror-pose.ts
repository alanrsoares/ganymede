// What a horror's limbs and eyes are doing right now, read off the sim. This
// only says how hard to pull: limbs.ts bends them.

import { clamp01 } from "~/engine/physics";
import type { LightCycle } from "~/world";
import { FORM_GROWTH, MOULT_GENS } from "~/world/tuning";
import type { Tell } from "./court";

export interface HorrorPose {
  dragX: number;
  dragY: number;
  clench: number;
  gaze: number;
  /** Change of form: 1 as it begins, 0 once the body has settled. */
  moult: number;
  /** Light leaking through the skin while it changes. Below 0 it has no light
   * left of its own: a hull that went dark. */
  heat: number;
  /** 1 as its wings cover its face, 0 once they are open (`RigDef.veil`). */
  veil: number;
}

/** Gens before a shot in which the limbs coil, then the gens they whip open. */
const COIL_GENS = 26;
const WHIP_GENS = 6;
/** Flow of the water past the body per cell/gen of its speed, and the most. */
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

/** A boss reloads twice a second in some forms, so coiling fully for each shot
 * reads as a spasm. It heaves on its own slow clock; a shot only kicks it. */
const HEAVE = 0.001; // radians per ms: one heave in about 6 s, for its weight
const KICK = 0.08;
export const bossClench = (now: number, fireCooldown: number): number =>
  0.42 * Math.sin(now * HEAVE) + KICK * clenchFor(fireCooldown);

/** 0 before `a`, 1 after `b`, eased between. */
const ramp = (a: number, b: number, t: number): number =>
  smooth(clamp01((t - a) / (b - a)));

/** How a body changes form, by age 0..1: it coils in and shuts, light builds
 * under the skin, then it throws itself open bigger than it was. `hold` is how
 * far this overrides the body's own heave, so it leaves and returns without a
 * snap. */
export const moultPose = (
  t: number,
): { clench: number; hold: number; heat: number; girth: number } => {
  const coil = ramp(0, 0.34, t);
  const open = ramp(0.6, 0.82, t);
  return {
    clench: coil - 1.6 * open,
    hold: ramp(0, 0.16, t) * (1 - ramp(0.82, 1, t)),
    heat: ramp(0.06, 0.5, t) * (1 - ramp(0.7, 1, t)),
    girth: 1 - 0.14 * coil + 0.26 * open - 0.12 * ramp(0.82, 1, t),
  };
};

/** Drawn size against the settled body: the sim takes the new radius at once,
 * the picture grows into it. */
export const moultScale = (s: LightCycle): number => {
  if (s.moult === undefined) return 1;
  const t = clamp01(s.moult / MOULT_GENS);
  const was = FORM_GROWTH[Math.max(0, (s.form ?? 0) - 1)];
  const now = FORM_GROWTH[s.form ?? 0];
  return (
    (was / now + (1 - was / now) * ramp(0.55, 0.85, t)) * moultPose(t).girth
  );
};

/** The Seraph comes in with its face covered, and opens its wings from it as it
 * begins to speak: in gens since it came. */
const UNVEIL = [42, 130] as const;

const veilOf = ({ skin, form, stagePath }: LightCycle): number =>
  skin === "seraph" && !form && stagePath
    ? 1 - ramp(...UNVEIL, stagePath.age)
    : 0;

const restClench = (s: LightCycle, now: number): number =>
  s.bodyRadius ? bossClench(now, s.fireCooldown) : clenchFor(s.fireCooldown);

/** `heading` is the drawn game angle, so a spinning body still looks and
 * trails the right way. */
export const horrorPose = (
  s: LightCycle,
  heading: number,
  pilot: LightCycle | undefined,
  now: number,
  tell: Pick<Tell, "clench" | "hold" | "heat"> | null = null,
): HorrorPose => {
  const c = Math.cos(heading);
  const n = Math.sin(heading);
  const local = (x: number, y: number) => [x * c - y * n, x * n + y * c];
  const speed = Math.hypot(s.vx, s.vy);
  const k = -Math.min(DRAG, DRAG_MAX / Math.max(speed, 0.001));
  const [dragX, dragY] = local(s.vx * k, s.vy * k);
  const [gx, gy] = pilot ? local(pilot.x - s.x, pilot.y - s.y) : [0, 1];
  const t = s.moult === undefined ? 1 : clamp01(s.moult / MOULT_GENS);
  const change = moultPose(t);
  const heave = restClench(s, now);
  const rest = tell ? heave + (tell.clench - heave) * tell.hold : heave;
  return {
    dragX,
    dragY,
    clench: rest + (change.clench - rest) * change.hold,
    gaze: Math.atan2(gx, gy),
    moult: 1 - t,
    heat: s.dark === undefined ? Math.max(change.heat, tell?.heat ?? 0) : -1,
    veil: veilOf(s),
  };
};
