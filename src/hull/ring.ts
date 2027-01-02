// What the structures have in common: parts in a ring, and the ways base.wgsl can
// move them or break them off.

import type { PartDef, RigDef } from "./catalog";

const TURN = Math.PI * 2;

/** `n` copies of a group of parts, spread round the middle. `at` gets the
 * angle clockwise from up, in degrees, and a point maker for that angle. */
export const around = (
  n: number,
  make: (
    deg: number,
    on: (r: number, z: number, off?: number) => [number, number, number],
    i: number,
  ) => PartDef[],
): PartDef[] =>
  Array.from({ length: n }, (_, i) => {
    const deg = (i * 360) / n;
    const on = (r: number, z: number, off = 0): [number, number, number] => {
      const a = (i / n + off / 360) * TURN;
      return [Math.sin(a) * r, Math.cos(a) * r, z];
    };
    return make(deg, on, i);
  }).flat();

/** How many armour plates a base wears. Each is one share of its health. */
export const BASE_PLATES = 8;
/** The order they break off in: never two neighbours in a row. */
export const BREAKS = [0, 3, 6, 1, 4, 7, 2, 5];

/** base.wgsl reads this from `lag`. The first three say how the center pad's forms
 * move a part. A `hinge` turns as one piece by `grip`, and does not bend. */
const MORPHS = { still: 0, tusk: 1, stone: 2, hinge: 3 } as const;

export const rig = (
  pivot: readonly [number, number, number],
  phase: number,
  swing = 0,
  morph: keyof typeof MORPHS = "still",
  grip = 0,
): RigDef => ({
  kind: "limb",
  pivot: [pivot[0], pivot[1]],
  length: 1,
  phase,
  swing,
  grip,
  lag: MORPHS[morph],
});

/** A part that opens as a ship comes near and closes on one that is held: it
 * turns back by half of `grip`, in radians, and then forward by all of it. */
export const clasp = (
  def: PartDef,
  root: readonly [number, number, number],
  grip: number,
  phase: number,
  swing = 0.03,
): PartDef => ({ ...def, rig: rig(root, phase, swing, "hinge", grip) });
