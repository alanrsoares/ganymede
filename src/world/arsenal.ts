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
    { every: 10, barrels: fan(3, 6), damage: 0.57 },
    { every: 10, barrels: fan(3, 6), damage: 0.71 },
    {
      every: 10,
      barrels: fan(3, 6),
      damage: 0.63,
      special: { nth: 4, barrels: pair(75, 4), damage: 0.5, seek: 0.08 },
    },
    {
      every: 9,
      barrels: fan(3, 6),
      damage: 0.62,
      special: { nth: 4, barrels: pair(75, 4), damage: 0.6, seek: 0.08 },
    },
    {
      every: 9,
      barrels: fan(5, 5),
      damage: 0.42,
      special: { nth: 4, barrels: pair(75, 4), damage: 0.7, seek: 0.08 },
    },
  ],
  maw: [
    { every: 13, barrels: fan(5, 9), damage: 0.46, life: 34, drink: 0.05 },
    { every: 13, barrels: fan(5, 9), damage: 0.54, life: 34, drink: 0.05 },
    { every: 13, barrels: fan(7, 8), damage: 0.52, life: 34, drink: 0.08 },
    { every: 13, barrels: fan(7, 8), damage: 0.57, life: 34, drink: 0.08 },
    {
      every: 13,
      barrels: fan(9, 8),
      damage: 0.48,
      life: 34,
      drink: 0.08,
      special: {
        nth: 4,
        barrels: AHEAD,
        damage: 2.4,
        life: 34,
        girth: 9,
        pierce: 9,
        drink: 0.3,
      },
    },
  ],
  shoal: [
    {
      every: 15,
      barrels: fan(3, 4),
      damage: 0.4,
      special: { nth: 3, barrels: pair(80, 4), damage: 0.5, seek: 0.08 },
    },
    {
      every: 15,
      barrels: fan(3, 4),
      damage: 0.42,
      special: { nth: 2, barrels: pair(80, 4), damage: 0.5, seek: 0.08 },
    },
    {
      every: 15,
      barrels: fan(3, 4),
      damage: 0.44,
      special: { nth: 2, barrels: pair(80, 4), damage: 0.55, seek: 0.07 },
    },
    {
      every: 15,
      barrels: fan(3, 4),
      damage: 0.44,
      special: {
        nth: 2,
        barrels: [...pair(70, 4), ...pair(110, 5)],
        damage: 0.42,
        seek: 0.07,
      },
    },
    {
      every: 15,
      barrels: fan(3, 4),
      damage: 0.46,
      special: {
        nth: 2,
        barrels: [...pair(60, 4), ...pair(95, 5), ...pair(130, 5)],
        damage: 0.4,
        seek: 0.08,
      },
    },
  ],

  // A steady wall of ribs.
  fighter: [
    { every: 15, barrels: [...pair(0, 1.6), ...pair(9)], damage: 0.73 },
    { every: 15, barrels: [...pair(0, 1.6), ...pair(9)], damage: 0.9 },
    {
      every: 15,
      barrels: [...pair(0, 1.6), ...pair(8), ...pair(16)],
      damage: 0.605,
    },
    {
      every: 14,
      barrels: [...pair(0, 1.6), ...pair(8), ...pair(16)],
      damage: 0.66,
    },
    {
      every: 14,
      barrels: [...pair(0, 1.6), ...pair(8), ...pair(16)],
      damage: 0.66,
      special: { nth: 4, barrels: AHEAD, damage: 3.08, pierce: 2, girth: 2 },
    },
  ],
  cage: [
    { every: 16, barrels: fan(5, 8), damage: 0.46 },
    { every: 16, barrels: fan(5, 8), damage: 0.54 },
    { every: 16, barrels: fan(7, 8), damage: 0.4 },
    { every: 16, barrels: fan(7, 8), damage: 0.43 },
    {
      every: 16,
      barrels: fan(9, 8),
      damage: 0.36,
      special: {
        nth: 4,
        barrels: pair(50, 6),
        damage: 1.1,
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
      damage: 0.42,
      special: { nth: 3, barrels: AHEAD, damage: 0.9, arc: 2 },
    },
    {
      every: 15,
      barrels: fan(3, 0, 2.5),
      damage: 0.46,
      special: { nth: 3, barrels: AHEAD, damage: 1, arc: 3 },
    },
    {
      every: 15,
      barrels: fan(3, 0, 2.5),
      damage: 0.48,
      special: { nth: 2, barrels: AHEAD, damage: 0.95, arc: 3 },
    },
    {
      every: 15,
      barrels: fan(3, 0, 2.5),
      damage: 0.52,
      special: { nth: 2, barrels: AHEAD, damage: 1.05, arc: 4 },
    },
    {
      every: 15,
      barrels: fan(5, 0, 2.2),
      damage: 0.37,
      special: { nth: 2, barrels: AHEAD, damage: 1.2, arc: 6 },
    },
  ],

  // Few, heavy and slow.
  heavy: [
    { every: 24, barrels: fan(3, 5, 4), damage: 0.9, girth: 1 },
    { every: 24, barrels: fan(3, 5, 4), damage: 1.3, girth: 1 },
    {
      every: 24,
      barrels: fan(3, 5, 4),
      damage: 1.32,
      girth: 1,
      special: { nth: 3, barrels: AHEAD, damage: 2.1, blast: 20, speed: 0.8 },
    },
    {
      every: 23,
      barrels: fan(5, 5, 3),
      damage: 0.88,
      girth: 1,
      special: { nth: 3, barrels: AHEAD, damage: 2.1, blast: 22, speed: 0.8 },
    },
    {
      every: 22,
      barrels: fan(5, 5, 3),
      damage: 0.88,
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
      damage: 1.6,
      blast: 14,
      speed: 0.62,
      girth: 2,
    },
    {
      every: 36,
      barrels: pair(2, 5),
      damage: 1.9,
      blast: 15,
      speed: 0.62,
      girth: 2,
    },
    {
      every: 36,
      barrels: fan(3, 7, 4),
      damage: 1.8,
      blast: 16,
      speed: 0.62,
      girth: 2,
    },
    {
      every: 36,
      barrels: fan(3, 7, 4),
      damage: 2.05,
      blast: 16,
      speed: 0.62,
      girth: 2,
    },
    {
      every: 36,
      barrels: fan(3, 7, 4),
      damage: 2.1,
      blast: 17,
      speed: 0.62,
      girth: 2,
      special: {
        nth: 4,
        barrels: AHEAD,
        damage: 3.2,
        blast: 32,
        speed: 0.5,
        girth: 5,
      },
    },
  ],
  reef: [
    {
      every: 14,
      barrels: [...fan(3, 10), ...pair(90)],
      damage: 0.58,
      life: 34,
      focus: 0.6,
    },
    {
      every: 14,
      barrels: [...fan(3, 10), ...pair(90)],
      damage: 0.67,
      life: 34,
      focus: 0.6,
    },
    {
      every: 14,
      barrels: [...fan(3, 10), ...pair(50), ...pair(90), ...pair(130)],
      damage: 0.7,
      life: 36,
      focus: 0.6,
    },
    {
      every: 14,
      barrels: [...fan(3, 10), ...pair(50), ...pair(90), ...pair(130)],
      damage: 0.79,
      life: 36,
      focus: 0.6,
    },
    {
      every: 14,
      barrels: [...fan(5, 9), ...pair(60), ...pair(95), ...pair(130), [180, 0]],
      damage: 0.64,
      life: 38,
      focus: 0.6,
    },
  ],

  // A sting that goes through, and turns to the next one.
  interceptor: [
    { every: 13, barrels: fan(3, 5), damage: 0.54, pierce: 1, seek: 0.005 },
    { every: 13, barrels: fan(3, 5), damage: 0.59, pierce: 1, seek: 0.005 },
    {
      every: 13,
      barrels: fan(3, 5),
      damage: 0.48,
      pierce: 1,
      seek: 0.005,
      special: { nth: 4, barrels: AHEAD, damage: 1.5, pierce: 5, speed: 1.5 },
    },
    {
      every: 12,
      barrels: fan(3, 5),
      damage: 0.49,
      pierce: 1,
      seek: 0.005,
      special: { nth: 4, barrels: AHEAD, damage: 1.7, pierce: 5, speed: 1.5 },
    },
    {
      every: 12,
      barrels: fan(5, 5),
      damage: 0.36,
      pierce: 1,
      seek: 0.005,
      special: { nth: 4, barrels: AHEAD, damage: 1.9, pierce: 5, speed: 1.5 },
    },
  ],
  needle: [
    {
      every: 26,
      barrels: AHEAD,
      damage: 1.7,
      pierce: 99,
      speed: 1.7,
      girth: 2,
    },
    { every: 26, barrels: AHEAD, damage: 2, pierce: 99, speed: 1.7, girth: 2 },
    {
      every: 26,
      barrels: AHEAD,
      damage: 2.3,
      pierce: 99,
      speed: 1.7,
      girth: 2,
    },
    {
      every: 26,
      barrels: AHEAD,
      damage: 2.5,
      pierce: 99,
      speed: 1.7,
      girth: 3,
    },
    {
      every: 26,
      barrels: AHEAD,
      damage: 2.6,
      pierce: 99,
      speed: 1.7,
      girth: 3,
      special: {
        nth: 3,
        barrels: pair(0, 11),
        damage: 1.2,
        pierce: 99,
        speed: 1.9,
        girth: 1,
      },
    },
  ],
  sickles: [
    {
      every: 22,
      barrels: pair(35),
      damage: 1.05,
      curl: 1.7,
      speed: 1.1,
      pierce: 3,
      girth: 3,
      focus: 0.8,
    },
    {
      every: 22,
      barrels: pair(35),
      damage: 1.2,
      curl: 1.7,
      speed: 1.1,
      pierce: 3,
      girth: 3,
      focus: 0.8,
    },
    {
      every: 22,
      barrels: [...pair(28), ...pair(55)],
      damage: 0.87,
      curl: 1.7,
      speed: 1.1,
      pierce: 3,
      girth: 3,
      focus: 0.8,
    },
    {
      every: 22,
      barrels: [...pair(28), ...pair(55)],
      damage: 0.96,
      curl: 1.7,
      speed: 1.1,
      pierce: 3,
      girth: 3,
      focus: 0.8,
    },
    {
      every: 22,
      barrels: [...pair(28), ...pair(55)],
      damage: 0.9,
      curl: 1.7,
      speed: 1.1,
      pierce: 3,
      girth: 3,
      focus: 0.8,
      special: {
        nth: 3,
        barrels: pair(75),
        damage: 1.5,
        curl: 1.7,
        speed: 1.1,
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
