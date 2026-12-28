// view: the light that falls when the eye in the wall looks (world/gaze.ts).

import { clamp01 } from "~/engine/physics";
import { SHAPE, SIGN } from "~/render/sprites";
import { ARENA, type Asteroid, type Look, type World } from "~/world";
import { GAZE, widthOf } from "~/world/gaze";
import { wardSize } from "./field";
import type { PushFn } from "./push";

const PALE: [number, number, number, number] = [0.86, 0.98, 0.9, 1];
/** The share of a layer, which must not carry into the kind. */
const FULL = 0.999;

const INK: [number, number, number, number] = [0.05, 0.012, 0.016, 1];

interface Shade {
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

/** The columns of a light that its rocks keep dark (`shaded` in world/gaze.ts).
 * They lie side by side, since two dark quads over each other show a line. */
export const shadesOf = (
  look: Look,
  rocks: readonly Pick<Asteroid, "x" | "y" | "size">[],
): readonly Shade[] => {
  const wide = widthOf(look);
  const [from, to] = [look.x - wide, look.x + wide];
  const inLight = rocks.filter(
    ({ x, y, size }) =>
      x + size > from &&
      x - size < to &&
      y > ARENA.y0 - size &&
      y < ARENA.y0 + ARENA.h,
  );
  const cuts = inLight
    .flatMap(({ x, size }) => [x - size, x + size])
    .concat(from, to)
    .filter((x) => x >= from && x <= to)
    .toSorted((a, b) => a - b);
  return cuts.slice(1).flatMap((right, i) => {
    const left = cuts[i];
    const mid = (left + right) / 2;
    const over = inLight.filter(({ x, size }) => Math.abs(x - mid) < size);
    const top = Math.min(...over.map(({ y }) => y));
    return over.length > 0 && right > left ? [{ left, right, top }] : [];
  });
};

const drawShades = (
  push: PushFn,
  cell: number,
  world: World,
  look: Look,
  lit: number,
): void => {
  const bottom = ARENA.y0 + ARENA.h;
  for (const { left, right, top } of shadesOf(look, world.asteroids.items))
    push(
      ((left + right) / 2 + 0.5) * cell,
      ((top + bottom) / 2) * cell,
      wardSize((right - left) / 2, cell),
      wardSize((bottom - top) / 2, cell),
      0,
      SHAPE.sign,
      INK,
      SIGN.shade + FULL * clamp01(lit),
    );
};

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
    drawShades(push, cell, world, look, burning ? left : t / warn);
  }
};
