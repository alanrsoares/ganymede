// view: the seal a caller hangs in, and its flare when the rite ends
// (world/calls.ts).

import { SHAPE } from "~/render/sprites";
import { BURST_RITE, type Rgb, type World } from "~/world";
import { riteShare } from "~/world/calls";
import { burstLife } from "~/world/tuning";
import { wardSize } from "./field";
import type { PushFn } from "./push";

const SEAL_REACH = 50; // cells from the middle to the outer ring
// Theirs. A seal the pilot opens has the colour of the pilot.
const BLOOD: Rgb = [1.0, 0.13, 0.1];

type Spot = { readonly x: number; readonly y: number };

/** `layer` as `SHAPE.seal` says. */
export const drawSeal = (
  push: PushFn,
  cell: number,
  at: Spot,
  layer: number,
  { reach = SEAL_REACH, rgb = BLOOD, alpha = 1 } = {},
): void => {
  const size = wardSize(reach, cell);
  const [x, y] = [(at.x + 0.5) * cell, (at.y + 0.5) * cell];
  push(x, y, size, size, 0, SHAPE.seal, [...rgb, alpha], layer);
};

export const drawRites = (
  push: PushFn,
  cell: number,
  now: number,
  world: World,
): void => {
  for (const s of world.ships.items)
    if (s.calls) drawSeal(push, cell, s, Math.min(0.999, riteShare(s)));
  for (const b of world.bursts.items) {
    const t = (now - b.start) / burstLife(b);
    if (b.kind === BURST_RITE && t >= 0 && t < 1)
      drawSeal(push, cell, b, 1 + t, { rgb: b.rgb });
  }
};
