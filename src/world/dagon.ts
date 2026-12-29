// Father Dagon, who comes when the hollow wing is beaten (docs/stages.md). The
// trench is his, so both of his attacks run with the breath of its water. While
// he holds his pillar he throws ice, and it falls where the water carries the
// pilot. When he lets go he swims, once in each breath out, along the row that
// the pilot was in: out over one edge of the fight, and in over the other.
//
// This says where and when. The sim (tick/dagon.ts), the picture and the bots all
// read it.

import { clamp01, lerp } from "~/engine/physics";
import { BREATH_GENS, breathAge, waterOf } from "./breath";
import { deltaX, wrapX } from "./math";
import { SEEN } from "./tuning";
import {
  ARENA,
  type IceFall,
  type LightCycle,
  type SwimRow,
  type World,
} from "./types";

export const THROW = {
  first: 46, // gens after he has taken hold
  every: 164,
  tell: 34, // gens that his arm is back before the first block leaves it
  blocks: 3,
  beat: 12, // gens from one block to the next
  air: 74, // gens that a block falls
  reach: 17, // cells from the middle of its mark
  aside: 44, // cells from the first mark to the other two
  damage: 2,
} as const;

/** Gens into a breath at which he takes a row, and at which he goes. */
export const SWIM = {
  set: 98,
  out: BREATH_GENS / 2,
  // Gens of his way: he is in the row, he leaves it, he is back in his place.
  down: 54,
  up: 124,
  home: 200,
  lap: 132, // and once across the fight
  reach: 24, // half of the row, in cells
  most: 3, // of his people at one time
} as const;

interface Spot {
  readonly x: number;
  readonly y: number;
}

/** A height at which the pilot sees what comes, with `room` cells round it. */
const fair = (y: number, room: number): number =>
  Math.min(
    ARENA.y0 + ARENA.h - room,
    Math.max(ARENA.y0 + ARENA.h * SEEN + room, y),
  );

/** Where block `i` of throw `k` comes down. The first falls where the water will
 * have the pilot by then, and the others on both sides of it. */
export const aimOf = (
  world: World,
  pilot: Spot,
  k: number,
  i: number,
): Spot => {
  const { x, y } = waterOf(world, THROW.air)?.(pilot) ?? pilot;
  const off = i === 0 ? 0 : i % 2 ? THROW.aside : -THROW.aside;
  const turn = k * 2.1; // no two throws in a row lie the same way
  return {
    x: wrapX(x + Math.cos(turn) * off),
    y: fair(y + Math.sin(turn) * off, THROW.reach),
  };
};

/** How far a block has come down, 0..1. */
export const fallen = ({ left }: IceFall): number =>
  clamp01(1 - left / THROW.air);

/** His arm goes back, and it is free again when the last block has left it. */
export const windUp = (age: number): number => {
  const t = ((age - THROW.first + THROW.tell) % THROW.every) / THROW.tell;
  const thrown = THROW.tell + THROW.beat * (THROW.blocks - 1);
  if (age < THROW.first - THROW.tell) return 0;
  return clamp01(t) * clamp01(1 + (thrown / THROW.tell - t) * 2);
};

/** The row that he takes now, and the way that he will swim it: first away from
 * the pilot, so he comes in at the pilot's back. */
export const takeRow = (
  world: World,
  body: Spot,
  pilot: Spot | undefined,
): SwimRow => {
  const phase = ((breathAge(world) % BREATH_GENS) + BREATH_GENS) % BREATH_GENS;
  return {
    out: world.age - phase + SWIM.out,
    from: body.y,
    y: fair(pilot?.y ?? body.y, SWIM.reach),
    way: pilot && deltaX(body.x, pilot.x) > 0 ? -1 : 1,
  };
};

/** The row that he has taken, and for how many gens he has been on his way.
 * Below 0 he only shows it. */
export interface Lap extends SwimRow {
  readonly gens: number;
}

export const lapOf = ({ boss, age }: World): Lap | null => {
  const row = boss?.row;
  const swims = boss?.body.stagePath?.kind === "swim";
  if (!row || !swims || boss.dying !== undefined) return null;
  const gens = age - row.out;
  return gens < SWIM.home ? { ...row, gens } : null;
};

/** The edge over which he comes back in. */
export const entryOf = ({ way }: SwimRow): number =>
  way > 0 ? ARENA.x0 : ARENA.x0 + ARENA.w;

const smooth = (t: number): number => {
  const k = clamp01(t);
  return k * k * (3 - 2 * k);
};

const RAMP = 0.12; // the share of a lap in which he gathers speed, or loses it
const across = (share: number): number => {
  const k = clamp01(share);
  const end = Math.min(k, 1 - k);
  const run = end < RAMP ? (end * end) / (2 * RAMP) : end - RAMP / 2;
  return (k < 0.5 ? run : 1 - RAMP - run) / (1 - RAMP);
};

/** Where his way has him. A lap ends where it began, because the edges of the
 * fight are one. */
const placeAt = ({ way, from, y }: Lap, gens: number): Spot => ({
  x: ARENA.x0 + ARENA.w * (0.5 + way * across(gens / SWIM.lap)),
  y:
    gens < SWIM.up
      ? lerp(from, y, smooth(gens / SWIM.down))
      : lerp(y, from, smooth((gens - SWIM.up) / (SWIM.home - SWIM.up))),
});

const STIFFNESS = 0.012;
const DAMPING = 0.17;
const CREEP = 0.9; // the most that he drifts at rest: any hull is faster
const drift = (v: number, off: number): number =>
  Math.max(-CREEP, Math.min(CREEP, v + off * STIFFNESS - v * DAMPING));

const OVER = 150; // cells over the pilot, where he rests if the window is tall
const restOver = (
  { y, stagePath }: LightCycle,
  pilot: Spot | undefined,
): number =>
  Math.max(ARENA.y0 + (stagePath?.holdY ?? 0), (pilot?.y ?? y) - OVER);

const HOLD = 0.1; // how fast he comes back to his way after a knock

const GAZE_MAX = 0.6;
const TURN_GENS = 46;
/** From the pilot to his course, and back. */
const headingOf = (
  s: Spot,
  pilot: Spot | undefined,
  lap: Lap | null,
  { vx, vy }: { readonly vx: number; readonly vy: number },
): number => {
  const gaze = pilot
    ? Math.atan2(deltaX(s.x, pilot.x), Math.max(40, pilot.y - s.y))
    : 0;
  const eyes = Math.max(-GAZE_MAX, Math.min(GAZE_MAX, gaze));
  if (!lap) return eyes;
  const { way, gens } = lap;
  const course = way * Math.atan2(Math.abs(vx) + 1, Math.max(0, vy));
  const on = smooth((gens + SWIM.out - SWIM.set) / TURN_GENS);
  const off = smooth((gens - SWIM.up) / (SWIM.home - SWIM.up));
  return eyes + (course - eyes) * on * (1 - off);
};

/** He hangs in the middle, over the pilot, until he goes. */
export const swimVelocity = (s: LightCycle, world: World) => {
  const pilot = world.ships.items.find((p) => p.id === world.controlledShipId);
  const lap = lapOf(world);
  const at = lap && placeAt(lap, lap.gens);
  const next = lap && lap.gens >= 0 && placeAt(lap, lap.gens + 1);
  const v =
    at && next
      ? {
          vx: next.x - at.x + deltaX(s.x, wrapX(at.x)) * HOLD,
          vy: next.y - at.y + (at.y - s.y) * HOLD,
        }
      : {
          vx: drift(s.vx, deltaX(s.x, ARENA.x0 + ARENA.w / 2)),
          vy: drift(s.vy, (lap?.from ?? restOver(s, pilot)) - s.y),
        };
  const turn = headingOf(s, pilot, lap, v);
  return { ...v, hx: Math.sin(turn), hy: Math.cos(turn) };
};
