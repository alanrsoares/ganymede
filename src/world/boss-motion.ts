// How a boss moves. Formations fly fixed velocities; a boss is steered toward a
// moving target through a damped spring, so it has weight: it leans into a
// move, overshoots, settles, and blends from one behaviour into the next.

import { normalize } from "~/engine/physics";
import { swimVelocity } from "./dagon";
import { clampFieldX } from "./math";
import { migoTarget } from "./migo";
import { scrollSpeed } from "./scroll";
import {
  ARENA,
  type LightCycle,
  type StagePathKind,
  type World,
} from "./types";

const PATHS = [
  "prowl",
  "stalk",
  "lunge",
  "orbit",
  "moult",
  "rise",
  "sink",
  "cling",
  "swim",
  "pounce",
  "play",
  "dance",
  "pick",
  "carry",
] as const;
export type BossPathKind = (typeof PATHS)[number];
/** Here the body does not turn: it is not yet awake, or it holds on. */
const STILL: readonly StagePathKind[] = ["rise", "sink", "cling", "play"];

const STIFFNESS = 0.012;
const DAMPING = 0.17;
const MAX_SPEED = 4.2;
/** Gens a new behaviour takes to reach full reach, so a phase never snaps. */
const EASE_IN_GENS = 70;
/** Room kept for the body and its limbs at the corridor walls. */
const WALL = 46;
/** Furthest the body turns from straight down-stage while it watches. */
const GAZE_MAX = 0.6;

// The lunge: shadow the pilot, rear back (the warning), plunge, climb home.
export const LUNGE = {
  shadow: 90,
  rear: 122,
  plunge: 158,
  cycle: 235,
} as const;
const REAR_UP = 16;
const PLUNGE_DEPTH = 84;
/** Cells the last boss leaves over the pilot, for a body as wide as its own. */
const PLUNGE_ROOM = 52;

type Target = readonly [x: number, y: number, stiffness: number];

const pilotOf = (world: World): LightCycle | undefined =>
  world.ships.items.find((s) => s.id === world.controlledShipId);

const lunge = (
  s: LightCycle,
  age: number,
  hold: number,
  px: number,
  depth: number,
): Target => {
  const t = age % LUNGE.cycle;
  if (t < LUNGE.shadow) return [px, hold, STIFFNESS];
  // From here the column is committed, so a pilot who read the warning is safe.
  if (t < LUNGE.rear) return [s.x, hold - REAR_UP, STIFFNESS * 1.5];
  if (t < LUNGE.plunge) return [s.x, hold + depth, STIFFNESS * 2.6];
  return [s.x, hold, STIFFNESS * 0.45];
};

const targetFor = (
  kind: Exclude<BossPathKind, "swim" | "pounce" | "dance">,
  s: LightCycle,
  age: number,
  hold: number,
  px: number,
  depth: number,
): Target => {
  const mid = ARENA.x0 + ARENA.w / 2;
  const reach = ARENA.w / 2 - WALL;
  const ease = Math.min(1, age / EASE_IN_GENS);
  switch (kind) {
    case "prowl": // a figure of eight, slow enough to lead with a shot
      return [
        mid + Math.sin(age * 0.015) * reach * 0.6 * ease,
        hold + Math.sin(age * 0.03) * 20 * ease,
        STIFFNESS,
      ];
    case "orbit": // a slow circle that comes low through the middle
      return [
        mid + Math.sin(age * 0.028) * reach * 0.62 * ease,
        hold + 24 * ease - Math.cos(age * 0.028) * 30 * ease,
        STIFFNESS,
      ];
    case "stalk": // hangs over the pilot, always a beat late
      return [px, hold + Math.sin(age * 0.05) * 9, STIFFNESS * 0.45];
    case "lunge":
      return lunge(s, age, hold, px, depth);
    case "moult": // sinks to the middle and hangs there while it changes
      return [mid, hold + 12, STIFFNESS * 0.7];
    case "rise":
    case "cling":
    case "play":
      return [mid, hold, STIFFNESS];
    case "pick":
    case "carry": {
      const [aside, y] = migoTarget(kind, age, hold);
      return [mid + aside, y, STIFFNESS * 1.6];
    }
    case "sink": // where it is
      return [s.x, s.y - ARENA.y0, STIFFNESS];
  }
};

export const isBossPath = (kind: StagePathKind): kind is BossPathKind =>
  (PATHS as readonly StagePathKind[]).includes(kind);

/** Velocity for one gen, plus a heading that keeps the face on the pilot. */
export const bossVelocity = (
  s: LightCycle,
  world: World,
  kind: BossPathKind,
): { vx: number; vy: number; hx: number; hy: number } => {
  if (kind === "swim") return swimVelocity(s, world);
  // tick/hound.ts puts it where its line has it, and tick/piper.ts a dancer.
  if (kind === "pounce" || kind === "dance")
    return { vx: 0, vy: 0, hx: s.dx, hy: s.dy };
  const pilot = pilotOf(world);
  const px = clampFieldX(pilot?.x ?? ARENA.x0 + ARENA.w / 2, WALL);
  const age = s.stagePath?.age ?? 0;
  const hold = s.stagePath?.holdY ?? 56;
  // The stone and the howl fill the lunge of the last boss, so its body must
  // not fall on the pilot as well.
  const room =
    s.emitter === "ruin" && pilot
      ? pilot.y - world.scrollY - PLUNGE_ROOM - hold
      : PLUNGE_DEPTH;
  const depth = Math.max(0, Math.min(PLUNGE_DEPTH, room));
  const [tx, ty, k] = targetFor(kind, s, age, hold, px, depth);

  const drift = -scrollSpeed(world);
  const vx = s.vx + (tx - s.x) * k - s.vx * DAMPING;
  const own = s.vy - drift;
  const vy = own + (world.scrollY + ty - s.y) * k - own * DAMPING;
  const over = Math.max(1, Math.hypot(vx, vy) / MAX_SPEED);

  const gaze =
    pilot && !STILL.includes(kind)
      ? Math.atan2(pilot.x - s.x, Math.max(40, pilot.y - s.y))
      : 0;
  const turn = Math.max(-GAZE_MAX, Math.min(GAZE_MAX, gaze));
  const [hx, hy] = normalize([Math.sin(turn), Math.cos(turn)], [0, 1]);
  return { vx: vx / over, vy: vy / over + drift, hx, hy };
};
