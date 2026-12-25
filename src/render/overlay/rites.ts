// view: the seal a caller hangs in, and its flare when the rite ends
// (world/calls.ts).

import { SHAPE } from "~/render/sprites";
import { BURST_RITE, type World } from "~/world";
import { riteShare } from "~/world/calls";
import { burstLife } from "~/world/tuning";
import { wardSize } from "./field";
import type { PushFn } from "./push";

const SEAL_REACH = 50; // cells from the middle to the outer ring
const BLOOD: [number, number, number, number] = [1.0, 0.13, 0.1, 1];

export const drawRites = (
  push: PushFn,
  cell: number,
  now: number,
  world: World,
): void => {
  const size = wardSize(SEAL_REACH, cell);
  const draw = (at: { x: number; y: number }, layer: number) => {
    const [x, y] = [(at.x + 0.5) * cell, (at.y + 0.5) * cell];
    push(x, y, size, size, 0, SHAPE.seal, BLOOD, layer);
  };
  for (const s of world.ships.items)
    if (s.calls) draw(s, Math.min(0.999, riteShare(s)));
  for (const b of world.bursts.items) {
    const t = (now - b.start) / burstLife(b);
    if (b.kind === BURST_RITE && t >= 0 && t < 1) draw(b, 1 + t);
  }
};
