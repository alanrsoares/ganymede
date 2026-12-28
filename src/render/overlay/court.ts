// view: what the last boss puts on the steps of its court, and how its body warns
// of it (world/court.ts).

import { clamp01 } from "~/engine/physics";
import { SHAPE, SIGN } from "~/render/sprites";
import type { World } from "~/world";
import {
  attackOf,
  type FloorSign,
  floorSigns,
  openSide,
  RUIN,
  TEETH,
} from "~/world/court";
import { dagonTell } from "./dagon";
import { wardSize } from "./field";
import { migoTell } from "./migo";
import { piperTell } from "./piper";
import type { Pull } from "./pulls";
import type { PushFn } from "./push";

type Tint = [number, number, number, number];
const TINTS: Record<FloorSign["kind"], Tint> = {
  lane: [1.0, 0.72, 0.34, 1], // the king's gold
  rung: [1.0, 0.72, 0.34, 1],
  pool: [0.78, 0.74, 1.0, 1],
  shadow: [1.0, 0.3, 0.12, 1],
  stone: [1.0, 0.66, 0.3, 1],
};
/** `lit` is the share of a layer, which must not carry into the kind. */
const FULL = 0.999;

export const drawCourt = (push: PushFn, cell: number, world: World): void => {
  for (const { kind, x, y, hw, hh, lit } of floorSigns(world))
    push(
      (x + 0.5) * cell,
      (y + 0.5) * cell,
      wardSize(hw, cell),
      wardSize(hh, cell),
      0,
      SHAPE.sign,
      TINTS[kind],
      SIGN[kind] + Math.min(FULL, lit),
    );
};

/** What the body of the boss does to warn of its attack. */
export interface Tell {
  /** The clench that it wants, and how far that overrides its own heave. */
  readonly clench: number;
  readonly hold: number;
  /** Light through the skin. */
  readonly heat: number;
  readonly pulls: readonly Pull[];
}
const CALM: Tell = { clench: 0, hold: 0, heat: 0, pulls: [] };

const REACH = 90; // of the pull on a limb that points, in cells
/** Limbs reach out to a place on one side of the body. */
const toward = (
  from: { readonly x: number; readonly y: number },
  dx: number,
  dy: number,
  force: number,
): Pull => ({ x: from.x + dx, y: from.y + dy, reach: REACH, force });

/** Up over `rise` gens before `at`, and gone `fade` gens after it. */
const swell = (t: number, at: number, rise: number, fade: number): number =>
  t < at ? clamp01(1 - (at - t) / rise) : clamp01(1 - (t - at) / fade);

export const tellOf = (world: World): Tell => {
  const at = attackOf(world);
  if (!at)
    return {
      ...CALM,
      ...dagonTell(world),
      ...piperTell(world),
      ...migoTell(world),
    };
  const { rite, age, from } = at;
  const sign = floorSigns(world).at(-1);
  if (rite === "rank" && sign) {
    // His hand points to the lane.
    const dx = Math.max(-60, Math.min(60, sign.x - from.x));
    return { ...CALM, pulls: [toward(from, dx, 46, 1.6 * sign.lit)] };
  }
  // The sleeves open.
  if (rite === "doors" && sign)
    return { ...CALM, clench: -1, hold: 0.85 * sign.lit };
  if (rite === "teeth") {
    const t = age % TEETH.every;
    const rows = Array.from({ length: TEETH.rows }, (_, i) =>
      swell(t, TEETH.first + i * TEETH.beat, 20, 12),
    );
    return { ...CALM, heat: 0.45 * Math.max(...rows) };
  }
  if (rite === "ruin") {
    // It rears back, and the long tentacle leans to the side that closes.
    const t = age % RUIN.every;
    const k = Math.floor(age / RUIN.every);
    const rear = swell(t, RUIN.howls, RUIN.howls - RUIN.falls, 26);
    const lean = toward(from, -openSide(k) * 56, 30, 2 * rear);
    return { clench: 0.7, hold: 0.8 * rear, heat: 0.3 * rear, pulls: [lean] };
  }
  return CALM;
};
