// view: the cosmic structures of a stage floor (world/structures.ts).

import { SHAPE } from "~/render/sprites";
import type { World } from "~/world";
import { STAR_CORE, STRUCTURE_REACH, standing } from "~/world/structures";
import type { PushFn } from "./push";

const EMBER: [number, number, number, number] = [1.0, 0.36, 0.14, 1];

export const drawStructures = (
  push: PushFn,
  cell: number,
  world: World,
): void => {
  for (const { kind, x, y } of standing(world)) {
    const size = (STRUCTURE_REACH[kind] * cell) / 1.1; // see wardSize
    const share = STAR_CORE / STRUCTURE_REACH.star;
    push(
      (x + 0.5) * cell,
      (y + 0.5) * cell,
      size,
      size,
      0,
      SHAPE.dead,
      EMBER,
      share,
    );
  }
};
