// view: the cosmic structures of a stage floor (world/structures.ts).

import { SHAPE } from "~/render/sprites";
import type { World } from "~/world";
import {
  isSpent,
  STAR_CORE,
  STRUCTURE_REACH,
  standing,
} from "~/world/structures";
import { wardSize } from "./field";
import type { PushFn } from "./push";

const EMBER: [number, number, number, number] = [1.0, 0.36, 0.14, 1];
const GOLD: [number, number, number, number] = [1.0, 0.8, 0.3, 1];

export const drawStructures = (
  push: PushFn,
  cell: number,
  world: World,
): void => {
  for (const s of standing(world)) {
    const size = wardSize(STRUCTURE_REACH[s.kind], cell);
    const [x, y] = [(s.x + 0.5) * cell, (s.y + 0.5) * cell];
    if (s.kind === "star") {
      const core = STAR_CORE / STRUCTURE_REACH.star;
      push(x, y, size, size, 0, SHAPE.dead, EMBER, core);
    } else {
      const spent = isSpent(world, s) ? 1 : 0;
      push(x, y, size, size, 0, SHAPE.gate, GOLD, spent);
    }
  }
};
