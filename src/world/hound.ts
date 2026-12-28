// The Hound of Tindalos, which comes when the last squadron is beaten
// (docs/stages.md). It has no place on the field: it comes out of a corner, goes
// through the place where the pilot was when the smoke rose, and folds into the
// angle that it makes at the other edge. Then it is a pack of three, and their
// lines cross where the pilot was. The eye looks at that same place.
//
// This says where and when. The sim (tick/hound.ts), the picture and the bots all
// read it.

import { clamp01, normalize } from "~/engine/physics";
import { SEEN } from "./tuning";
import { ARENA, type HoundRun, type StageLook } from "./types";

/** The two forms, in gens of the form: `first` smoke, then one each `every`. It
 * smokes for `warn`, and each of a pack goes a `beat` after the last one. */
interface Pace {
  readonly first: number;
  readonly every: number;
  readonly warn: number;
  readonly beat: number;
  readonly pack: number;
}
export const PACE: readonly Pace[] = [
  { first: 56, every: 160, warn: 78, beat: 0, pack: 1 },
  { first: 96, every: 214, warn: 84, beat: 30, pack: 3 },
];

const SPEED = 5.2; // cells per gen
const FOLD = 9; // gens to unfold from a corner, and to fold into one
export const FADE = 26; // gens that an angle takes to close behind it
/** Cells from the middle of its line to its edge. */
export const LINE = 16;
/** It passes the pilot this far off. Dead ahead, it would push the pilot along
 * the whole line. */
const ASIDE = 3;
const INSET = 2; // cells: an edge of the fight is also the opposite edge
/** The lower corners of a tall window are as high as the thumbs of its pilot. */
const THUMBS = 0.74;

interface Spot {
  readonly x: number;
  readonly y: number;
}

const edges = () => ({
  left: ARENA.x0 + INSET,
  right: ARENA.x0 + ARENA.w - INSET,
  top: ARENA.y0 + INSET,
  low: ARENA.y0 + ARENA.h - INSET,
});

export const cornersOf = (): readonly Spot[] => {
  const { left, right, top, low } = edges();
  const foot = ARENA.h > ARENA.w ? ARENA.y0 + ARENA.h * THUMBS : low;
  return [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: foot },
    { x: left, y: foot },
  ];
};

const far = (a: Spot, b: Spot): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Where a line from a corner through `aim` meets an edge. */
const exitOf = (from: Spot, aim: Spot): Spot => {
  const { left, right, top, low } = edges();
  const [ux, uy] = normalize([aim.x - from.x, aim.y - from.y], [0, 1]);
  const along = (u: number, at: number, lo: number, hi: number): number =>
    u === 0 ? Number.POSITIVE_INFINITY : ((u > 0 ? hi : lo) - at) / u;
  const t = Math.min(
    along(ux, from.x, left, right),
    along(uy, from.y, top, low),
  );
  return { x: from.x + ux * t, y: from.y + uy * t };
};

/** Wave `k` of a form, that begins to smoke at `smoke`. It never comes out of the
 * corner nearest to the pilot, who would have no room there. */
export const runsOf = (
  form: number,
  k: number,
  smoke: number,
  pilot: Spot,
  ships: readonly number[],
): HoundRun[] => {
  const { warn, beat } = PACE[form];
  const y = Math.max(pilot.y, ARENA.y0 + ARENA.h * SEEN + LINE);
  const corners = cornersOf()
    .toSorted((a, b) => far(b, pilot) - far(a, pilot))
    .slice(0, 3);
  return ships.map((ship, i) => {
    const from = corners[(k + i) % corners.length];
    const [ux, uy] = normalize([pilot.x - from.x, y - from.y], [0, 1]);
    const to = exitOf(from, { x: pilot.x - uy * ASIDE, y: y + ux * ASIDE });
    const out = smoke + warn + i * beat;
    const home = out + far(from, to) / SPEED;
    return { ship, from, to, smoke, out, home };
  });
};

const SPLIT = { far: 74, gens: 40 } as const;
/** One becomes three: they part from the place where it changed. */
export const splitOf = (at: Spot, ships: readonly number[]): HoundRun[] =>
  ships.map((ship, i) => {
    const a = (i * Math.PI * 2) / ships.length;
    const to = {
      x: at.x + Math.sin(a) * SPLIT.far,
      y: at.y + Math.cos(a) * SPLIT.far,
    };
    return { ship, from: at, to, smoke: 0, out: 0, home: SPLIT.gens };
  });

/** How far the smoke has come along the line, 0..1. It goes when this is 1. */
export const smoked = ({ smoke, out }: HoundRun, age: number): number =>
  out > smoke ? clamp01((age - smoke) / (out - smoke)) : 1;

/** Where a Hound is on its way, and how far it is open, 0..1. */
export const strideOf = (
  { from, to, smoke, out, home }: HoundRun,
  age: number,
) => {
  const t = clamp01((age - out) / (home - out));
  const folds = clamp01((home - age) / FOLD);
  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
    angle: Math.atan2(to.x - from.x, to.y - from.y),
    // As one becomes three nothing warns of it, so it cannot hurt.
    open: Math.min(folds, out > smoke ? clamp01((age - out) / FOLD) : 0.99),
  };
};

/** Cells from a place to the line, and how far along the line that is, 0..1. */
export const offLine = ({ from, to }: HoundRun, { x, y }: Spot) => {
  const [ux, uy] = normalize([to.x - from.x, to.y - from.y], [0, 1]);
  const along = (x - from.x) * ux + (y - from.y) * uy;
  return {
    off: Math.abs((x - from.x) * uy - (y - from.y) * ux),
    t: along / far(from, to),
  };
};

/** The eye looks as the smoke rises: at wave `from`, then at each `step`-th. */
export const looksWith = (
  form: number,
  from: number,
  step: number,
): StageLook[] =>
  Array.from({ length: 8 }, (_, i) => ({
    at: PACE[form].first + (from + i * step) * PACE[form].every,
    warn: 60,
  }));
