// view: where the Hound comes from and where it goes (world/hound.ts): the smoke
// in a corner, the line that it takes, and the angle that it folds into.

import { clamp01 } from "~/engine/physics";
import { SHAPE, SIGN } from "~/render/sprites";
import { ARENA, type HoundRun, type World } from "~/world";
import { FADE, LINE, smoked, strideOf } from "~/world/hound";
import { wardSize } from "./field";
import type { PushFn, Rgba } from "./push";

const DANGER: Rgba = [1, 0.3, 0.12, 1]; // as the row of Father Dagon
const WET: Rgba = [0.42, 0.8, 1, 1];
const LINE_ROOM = 1.5; // the smoke of a line spills over its edges
const MOUTH = 110; // cells that the smoke of a corner reaches
const CUT = 30; // and the angle at the other end
const SOLID = { size: 34, off: 46 }; // what it folds out of, in cells
const SHOWN_GENS = 12;

type Spot = HoundRun["from"];

/** Which edge a place is on along one axis: 1 at the low end, -1 at the high. */
const edgeOf = (at: number, lo: number, size: number): number => {
  if (at < lo + 4) return 1;
  return at > lo + size - 4 ? -1 : 0;
};

/** Into the field: on the slant out of a corner, straight off an edge. */
const inward = ({ x, y }: Spot, corner: boolean): number => {
  const dx = edgeOf(x, ARENA.x0, ARENA.w);
  // The lower corners of a tall window stand on the thumbs, not on its edge.
  const dy = edgeOf(y, ARENA.y0, ARENA.h) || (corner ? -1 : 0);
  return Math.atan2(-dy, dx);
};

/** Where the solid turns: on the slant, a little way out of its corner. */
const outOf = (corner: Spot): Spot => {
  const turn = inward(corner, true);
  return {
    x: corner.x + Math.cos(turn) * SOLID.off,
    y: corner.y - Math.sin(turn) * SOLID.off,
  };
};

export const drawHound = (
  push: PushFn,
  cell: number,
  { boss }: World,
  still: boolean,
  plain: boolean,
): void => {
  const age = boss?.body.stagePath?.age ?? 0;
  const sign = (
    { x, y }: Spot,
    size: readonly [long: number, wide: number],
    turn: number,
    [r, g, b]: Rgba,
    alpha: number,
    kind: number,
    share: number,
  ) =>
    push(
      (x + 0.5) * cell,
      (y + 0.5) * cell,
      wardSize(size[0], cell),
      wardSize(size[1], cell),
      turn,
      SHAPE.sign,
      [r, g, b, alpha],
      kind +
        (plain ? SIGN.plain : 0) +
        0.499 * clamp01(share) +
        (still ? 0.5 : 0),
    );
  const angle = (
    at: Spot,
    reach: number,
    corner: boolean,
    lit: number,
    come: number,
  ) =>
    lit > 0 &&
    sign(at, [reach, reach], inward(at, corner), WET, lit, SIGN.angle, come);
  const solid = (from: Spot, lit: number, come: number) =>
    lit > 0 &&
    sign(outOf(from), [SOLID.size, SOLID.size], 0, WET, lit, SIGN.solid, come);
  /** What is left of its line, from where it is now. */
  const line = (run: HoundRun, lit: number, come: number) => {
    const at = age > run.out ? strideOf(run, age) : run.from;
    const [dx, dy] = [run.to.x - at.x, run.to.y - at.y];
    const mid = { x: at.x + dx / 2, y: at.y + dy / 2 };
    const size = [Math.hypot(dx, dy) / 2, LINE * LINE_ROOM] as const;
    sign(mid, size, Math.atan2(-dy, dx), DANGER, lit, SIGN.scent, come);
  };
  for (const run of boss?.runs ?? []) {
    const come = smoked(run, age);
    const up = clamp01((age - run.smoke) / SHOWN_GENS);
    const left = (from: number) => up * (1 - clamp01((age - from) / FADE));
    angle(run.to, CUT, false, left(run.home), 0.3 + 0.7 * come);
    if (run.out <= run.smoke) continue; // it was here when it split
    angle(run.from, MOUTH, true, left(run.out), come);
    if (age < run.home) line(run, up, come);
    solid(run.from, left(run.out), come);
  }
};
