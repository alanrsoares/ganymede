// The pilot's shots, by the gun that fired them: one look for each hull and
// path, which grows with the level of the gun. The violet-to-coral band belongs
// to the enemy, so no colour here has a green under 0.6 (shmup-readability test).

import { SHAPE } from "~/render/sprites";
import type { Bullet, ShotLook } from "~/world";
import type { Arm } from "~/world/arsenal";
import type { PushFn, Rgba } from "./push";

interface ShotArt {
  readonly rgb: readonly [number, number, number];
  /** Half-extents in cells at level 1. */
  readonly width: number;
  readonly length: number;
}

const ART: Readonly<Record<Arm, ShotArt>> = {
  scout: { rgb: [0.35, 1, 0.85], width: 1, length: 3.6 },
  maw: { rgb: [0.9, 1, 0.6], width: 1.5, length: 2.6 },
  shoal: { rgb: [0.3, 0.85, 1], width: 1.1, length: 3 },
  fighter: { rgb: [0.55, 0.9, 1], width: 1.1, length: 4.4 },
  cage: { rgb: [1, 0.92, 0.7], width: 0.9, length: 4 },
  storm: { rgb: [0.55, 0.75, 1], width: 1.2, length: 5 },
  heavy: { rgb: [1, 0.78, 0.35], width: 1.6, length: 3.6 },
  furnace: { rgb: [1, 0.7, 0.25], width: 2.2, length: 3 },
  reef: { rgb: [0.5, 1, 0.65], width: 1.2, length: 2.8 },
  interceptor: { rgb: [0.65, 1, 0.45], width: 0.8, length: 5 },
  needle: { rgb: [0.75, 1, 0.95], width: 0.8, length: 8 },
  sickles: { rgb: [0.7, 0.8, 1], width: 1, length: 4.6 },
};

/** Each level adds this share of the size at level 1. */
const GROWTH = 0.12;
const ALPHA = 0.7;
const SPECIAL_ALPHA = 0.9;

export const drawPilotShot = (
  push: PushFn,
  { x, y, angle, traits }: Bullet,
  look: ShotLook,
  cellPx: number,
  cellPy: number,
): void => {
  const { rgb, width, length } = ART[look.arm];
  const grown = 1 + GROWTH * (look.level - 1);
  push(
    (x + 0.5) * cellPx,
    (y + 0.5) * cellPy,
    (width * grown + (traits?.girth ?? 0)) * cellPx,
    length * grown * cellPy,
    angle,
    SHAPE.bolt,
    [...rgb, look.special ? SPECIAL_ALPHA : ALPHA],
  );
};

/** The colour of a muzzle flash or a hit from this gun. */
export const shotTint = (look: ShotLook): Rgba => [...ART[look.arm].rgb, 1];
