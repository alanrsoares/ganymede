// The pilot's gun in the stages, as plain data: one row for each hull before its
// path is chosen, one for each path after, and in a row one gun for each weapon
// level. tick/interactions/weapons.ts fires it, tick/projectiles.ts lands it.
// Rank scales every bolt on top of this (bulletDamageFor).

import type { PathId } from "./paths";
import type { Archetype } from "./types";

/** Whose gun it is: the hull's own, or the path that replaced it. */
export type Arm = Archetype | PathId;

/** Degrees off the aim, clockwise, and cells to the right of the nose. */
export type Barrel = readonly [angle: number, side: number];

/** What a bolt does beyond a straight flight that ends in its first target. */
export interface ShotTraits {
  /** Cells added to its reach on a target, for a shot that is drawn big. */
  readonly girth?: number;
  /** Enemies it goes through before the one that stops it. */
  readonly pierce?: number;
  /** Radians per gen it turns toward the nearest enemy. */
  readonly seek?: number;
  /** Degrees per gen it turns back across the aim. */
  readonly curl?: number;
  /** Cells around the hit that take the same damage. */
  readonly blast?: number;
  /** Further enemies that lightning reaches from the hit. */
  readonly arc?: number;
  /** Shield the pilot gets back for a hit. */
  readonly drink?: number;
}

export interface Volley extends ShotTraits {
  readonly barrels: readonly Barrel[];
  /** Of each bolt, before the rank. */
  readonly damage: number;
  /** Share of BULLET_SPEED. */
  readonly speed?: number;
  /** Gens it flies. Unset, it crosses the window. */
  readonly life?: number;
}

export interface Gun extends Volley {
  /** Gens between volleys. */
  readonly every: number;
  /** Share of its angle a barrel keeps under Focus. Unset, all fly abreast. */
  readonly focus?: number;
  /** Goes out with every nth volley. */
  readonly special?: Volley & { readonly nth: number };
}

/** `n` barrels, `step` degrees and `gap` cells apart. */
const fan = (n: number, step: number, gap = 0): Barrel[] =>
  Array.from({ length: n }, (_, i): Barrel => {
    const k = i - (n - 1) / 2;
    return [k * step, k * gap];
  });

const pair = (angle: number, side = 0): Barrel[] => [
  [-angle, -side],
  [angle, side],
];

const AHEAD: readonly Barrel[] = [[0, 0]];

export const ARSENAL: Readonly<
  Record<Arm, readonly [Gun, Gun, Gun, Gun, Gun]>
> = {
  // Quick small teeth. Leeches leave the flanks from the third level.
  scout: [
    { every: 12, barrels: fan(3, 6), damage: 0.7 },
    { every: 12, barrels: fan(3, 6), damage: 0.8 },
    {
      every: 12,
      barrels: fan(3, 6),
      damage: 0.7,
      special: { nth: 4, barrels: pair(75, 4), damage: 0.97, seek: 0.08 },
    },
    {
      every: 11,
      barrels: fan(3, 6),
      damage: 0.7,
      special: { nth: 3, barrels: pair(75, 4), damage: 0.97, seek: 0.08 },
    },
    {
      every: 11,
      barrels: fan(5, 5),
      damage: 0.5,
      special: { nth: 3, barrels: pair(75, 4), damage: 0.97, seek: 0.08 },
    },
  ],
  maw: [
    { every: 13, barrels: fan(5, 9), damage: 0.45, life: 30, drink: 0.02 },
    { every: 13, barrels: fan(5, 9), damage: 0.52, life: 30, drink: 0.02 },
    { every: 13, barrels: fan(7, 8), damage: 0.47, life: 30, drink: 0.03 },
    { every: 13, barrels: fan(7, 8), damage: 0.54, life: 30, drink: 0.03 },
    {
      every: 13,
      barrels: fan(9, 8),
      damage: 0.49,
      life: 30,
      drink: 0.03,
      special: {
        nth: 4,
        barrels: AHEAD,
        damage: 2.8,
        life: 30,
        girth: 9,
        pierce: 9,
        drink: 0.1,
      },
    },
  ],
  shoal: [
    {
      every: 15,
      barrels: fan(3, 4),
      damage: 0.46,
      special: { nth: 3, barrels: pair(80, 4), damage: 0.64, seek: 0.08 },
    },
    {
      every: 15,
      barrels: fan(3, 4),
      damage: 0.48,
      special: { nth: 2, barrels: pair(80, 4), damage: 0.64, seek: 0.08 },
    },
    {
      every: 15,
      barrels: fan(3, 4),
      damage: 0.51,
      special: { nth: 2, barrels: pair(80, 4), damage: 0.74, seek: 0.09 },
    },
    {
      every: 15,
      barrels: fan(3, 4),
      damage: 0.51,
      special: {
        nth: 2,
        barrels: [...pair(70, 4), ...pair(110, 5)],
        damage: 0.55,
        seek: 0.09,
      },
    },
    {
      every: 15,
      barrels: fan(3, 4),
      damage: 0.51,
      special: {
        nth: 2,
        barrels: [...pair(60, 4), ...pair(95, 5), ...pair(130, 5)],
        damage: 0.55,
        seek: 0.1,
      },
    },
  ],

  // A steady wall of ribs.
  fighter: [
    { every: 15, barrels: [...pair(0, 1.6), ...pair(9)], damage: 0.73 },
    { every: 15, barrels: [...pair(0, 1.6), ...pair(9)], damage: 0.81 },
    {
      every: 15,
      barrels: [...pair(0, 1.6), ...pair(8), ...pair(16)],
      damage: 0.55,
    },
    {
      every: 14,
      barrels: [...pair(0, 1.6), ...pair(8), ...pair(16)],
      damage: 0.58,
    },
    {
      every: 14,
      barrels: [...pair(0, 1.6), ...pair(8), ...pair(16)],
      damage: 0.58,
      special: { nth: 4, barrels: AHEAD, damage: 3.17, pierce: 2, girth: 2 },
    },
  ],
  cage: [
    { every: 16, barrels: fan(5, 8), damage: 0.47 },
    { every: 16, barrels: fan(5, 8), damage: 0.54 },
    { every: 16, barrels: fan(7, 9), damage: 0.47 },
    { every: 16, barrels: fan(7, 9), damage: 0.52 },
    {
      every: 16,
      barrels: fan(9, 9),
      damage: 0.47,
      // The ribs close.
      special: {
        nth: 4,
        barrels: pair(50, 6),
        damage: 1.23,
        curl: 1.6,
        pierce: 2,
        girth: 3,
      },
    },
  ],
  storm: [
    {
      every: 15,
      barrels: fan(3, 0, 2.5),
      damage: 0.56,
      special: { nth: 3, barrels: AHEAD, damage: 1.12, arc: 2 },
    },
    {
      every: 15,
      barrels: fan(3, 0, 2.5),
      damage: 0.62,
      special: { nth: 3, barrels: AHEAD, damage: 1.34, arc: 3 },
    },
    {
      every: 15,
      barrels: fan(3, 0, 2.5),
      damage: 0.62,
      special: { nth: 2, barrels: AHEAD, damage: 1.34, arc: 3 },
    },
    {
      every: 15,
      barrels: fan(3, 0, 2.5),
      damage: 0.69,
      special: { nth: 2, barrels: AHEAD, damage: 1.57, arc: 4 },
    },
    {
      every: 15,
      barrels: fan(5, 0, 2.2),
      damage: 0.5,
      special: { nth: 2, barrels: AHEAD, damage: 1.9, arc: 6 },
    },
  ],

  // Few, heavy and slow.
  heavy: [
    { every: 24, barrels: fan(3, 5, 4), damage: 1.04, girth: 1 },
    { every: 24, barrels: fan(3, 5, 4), damage: 1.21, girth: 1 },
    {
      every: 24,
      barrels: fan(3, 5, 4),
      damage: 1.16,
      girth: 1,
      special: { nth: 3, barrels: AHEAD, damage: 1.99, blast: 20, speed: 0.8 },
    },
    {
      every: 23,
      barrels: fan(5, 5, 3),
      damage: 0.8,
      girth: 1,
      special: { nth: 3, barrels: AHEAD, damage: 2, blast: 22, speed: 0.8 },
    },
    {
      every: 22,
      barrels: fan(5, 5, 3),
      damage: 0.8,
      girth: 1,
      special: {
        nth: 3,
        barrels: pair(4, 5),
        damage: 1.7,
        blast: 22,
        speed: 0.8,
      },
    },
  ],
  furnace: [
    {
      every: 36,
      barrels: pair(2, 5),
      damage: 1.9,
      blast: 18,
      speed: 0.62,
      girth: 2,
    },
    {
      every: 36,
      barrels: pair(2, 5),
      damage: 2.2,
      blast: 20,
      speed: 0.62,
      girth: 2,
    },
    {
      every: 36,
      barrels: fan(3, 7, 4),
      damage: 1.9,
      blast: 22,
      speed: 0.62,
      girth: 2,
    },
    {
      every: 36,
      barrels: fan(3, 7, 4),
      damage: 2.2,
      blast: 25,
      speed: 0.62,
      girth: 2,
    },
    {
      every: 36,
      barrels: fan(3, 7, 4),
      damage: 2.4,
      blast: 28,
      speed: 0.62,
      girth: 2,
      special: {
        nth: 4,
        barrels: AHEAD,
        damage: 4,
        blast: 46,
        speed: 0.5,
        girth: 5,
      },
    },
  ],
  reef: [
    {
      every: 14,
      barrels: [...fan(3, 12), ...pair(90)],
      damage: 0.57,
      life: 34,
      focus: 1,
    },
    {
      every: 14,
      barrels: [...fan(3, 12), ...pair(90)],
      damage: 0.67,
      life: 34,
      focus: 1,
    },
    {
      every: 14,
      barrels: [...fan(3, 12), ...pair(50), ...pair(90), ...pair(130)],
      damage: 0.67,
      life: 34,
      focus: 1,
    },
    {
      every: 14,
      barrels: [...fan(3, 12), ...pair(50), ...pair(90), ...pair(130)],
      damage: 0.76,
      life: 34,
      focus: 1,
    },
    {
      every: 14,
      barrels: [
        ...fan(5, 11),
        ...pair(60),
        ...pair(95),
        ...pair(130),
        [180, 0],
      ],
      damage: 0.67,
      life: 36,
      focus: 1,
    },
  ],

  // A sting that goes through, and two darts beside it.
  interceptor: [
    { every: 13, barrels: fan(3, 5), damage: 0.55, pierce: 1 },
    { every: 13, barrels: fan(3, 5), damage: 0.66, pierce: 1 },
    {
      every: 13,
      barrels: fan(3, 5),
      damage: 0.59,
      pierce: 1,
      special: { nth: 4, barrels: AHEAD, damage: 2.15, pierce: 5, speed: 1.5 },
    },
    {
      every: 12,
      barrels: fan(3, 5),
      damage: 0.56,
      pierce: 1,
      special: { nth: 4, barrels: AHEAD, damage: 2.25, pierce: 5, speed: 1.5 },
    },
    {
      every: 12,
      barrels: fan(5, 5),
      damage: 0.41,
      pierce: 1,
      special: { nth: 4, barrels: AHEAD, damage: 2.3, pierce: 5, speed: 1.5 },
    },
  ],
  needle: [
    {
      every: 26,
      barrels: AHEAD,
      damage: 2.14,
      pierce: 99,
      speed: 1.7,
      girth: 3,
    },
    {
      every: 26,
      barrels: AHEAD,
      damage: 2.49,
      pierce: 99,
      speed: 1.7,
      girth: 3,
    },
    {
      every: 26,
      barrels: AHEAD,
      damage: 3.13,
      pierce: 99,
      speed: 1.7,
      girth: 4,
    },
    {
      every: 26,
      barrels: AHEAD,
      damage: 3.56,
      pierce: 99,
      speed: 1.7,
      girth: 4,
    },
    {
      every: 26,
      barrels: AHEAD,
      damage: 3.85,
      pierce: 99,
      speed: 1.7,
      girth: 5,
      special: {
        nth: 3,
        barrels: pair(0, 11),
        damage: 1.71,
        pierce: 99,
        speed: 1.9,
        girth: 2,
      },
    },
  ],
  sickles: [
    {
      every: 22,
      barrels: pair(45),
      damage: 1.23,
      curl: 2.2,
      pierce: 3,
      girth: 3,
      focus: 0.6,
    },
    {
      every: 22,
      barrels: pair(45),
      damage: 1.42,
      curl: 2.2,
      pierce: 3,
      girth: 3,
      focus: 0.6,
    },
    {
      every: 22,
      barrels: [...pair(28), ...pair(58)],
      damage: 0.95,
      curl: 2.2,
      pierce: 3,
      girth: 3,
      focus: 0.6,
    },
    {
      every: 22,
      barrels: [...pair(28), ...pair(58)],
      damage: 1.1,
      curl: 2.2,
      pierce: 3,
      girth: 3,
      focus: 0.6,
    },
    {
      every: 22,
      barrels: [...pair(28), ...pair(58)],
      damage: 1.19,
      curl: 2.2,
      pierce: 3,
      girth: 3,
      focus: 0.6,
      special: {
        nth: 3,
        barrels: pair(85),
        damage: 2.09,
        curl: 2,
        pierce: 9,
        girth: 7,
      },
    },
  ],
};

/** The gun of a hull on a path, or on none yet, at a weapon level. */
export const gunFor = (arm: Arm, level: number): Gun => {
  const row = ARSENAL[arm];
  return row[Math.min(row.length, Math.max(1, level)) - 1];
};
