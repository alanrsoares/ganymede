// view: the light that falls when the eye in the wall looks (world/gaze.ts).

import { clamp01 } from "~/engine/physics";
import { SHAPE, SIGN } from "~/render/sprites";
import { ARENA, type World } from "~/world";
import { GAZE, widthOf } from "~/world/gaze";
import { wardSize } from "./field";
import type { PushFn } from "./push";

const PALE: [number, number, number, number] = [0.86, 0.98, 0.9, 1];
/** The share of a layer, which must not carry into the kind. */
const FULL = 0.999;

export const drawGaze = (push: PushFn, cell: number, world: World): void => {
  for (const look of world.looks ?? []) {
    const { x, t, warn } = look;
    const burning = t >= warn;
    const left = 1 - (t - warn - GAZE.burn) / GAZE.fade;
    push(
      (x + 0.5) * cell,
      (ARENA.y0 + ARENA.h / 2) * cell,
      wardSize(widthOf(look), cell),
      wardSize(ARENA.h, cell), // its ends lie outside the picture
      0,
      SHAPE.sign,
      PALE,
      burning
        ? SIGN.burn + FULL * clamp01(left)
        : SIGN.gaze + FULL * clamp01(t / warn),
    );
  }
};
