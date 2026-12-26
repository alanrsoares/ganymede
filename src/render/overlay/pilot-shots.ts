// The pilot's shots, by the gun that fired them: one drawing for each hull and
// path (`gunShot` in overlay.wgsl), which grows with the level of the gun. They
// are cold light with no white heart and no ink: both of those, and the
// violet-to-coral band, belong to the enemy (shmup-readability test).

import { clamp01 } from "~/engine/physics";
import { either } from "~/render/palette";
import { BLAST, SHAPE } from "~/render/sprites";
import {
  BURST_DETONATION,
  BURST_IMPACT,
  type Bullet,
  isPath,
  MAX_WEAPON,
  type ShotLook,
} from "~/world";
import { type Arm, gunFor } from "~/world/arsenal";
import type { PushFn, Rgba } from "./push";

/** What `SHAPE.dart` draws; the numbers are those of `gunShot`. */
const DART = {
  leech: 0,
  teeth: 1,
  bite: 2,
  minnow: 3,
  bone: 4,
  rib: 5,
  spark: 6,
  ball: 7,
  slug: 8,
  coal: 9,
  coral: 10,
  sting: 11,
  lance: 12,
  sickle: 13,
} as const;
type Dart = (typeof DART)[keyof typeof DART];

type Size = readonly [halfWidth: number, halfLength: number];
interface Cast {
  readonly dart: Dart;
  /** Half-extents in cells at level 1 and full-grown. */
  readonly from: Size;
  readonly to: Size;
}

interface ShotArt {
  readonly rgb: readonly [number, number, number];
  readonly bolt: Cast;
  /** What goes out with every nth volley. */
  readonly special: Cast;
  /** What a hit throws out. */
  readonly hit: number;
}

const cast = (dart: Dart, from: Size, to: Size = from): Cast => ({
  dart,
  from,
  to,
});

const ART: Readonly<Record<Arm, ShotArt>> = {
  // The eel spits leeches.
  scout: {
    rgb: [0.16, 1, 0.76],
    bolt: cast(DART.leech, [1.5, 4], [2.4, 6.4]),
    special: cast(DART.leech, [2.6, 7], [3.4, 9]),
    hit: BLAST.splash,
  },
  maw: {
    rgb: [0.42, 1, 0.76],
    bolt: cast(DART.teeth, [2.3, 2.3], [3.3, 3.2]),
    special: cast(DART.bite, [11, 11]),
    hit: BLAST.snap,
  },
  shoal: {
    rgb: [0.25, 0.8, 1],
    bolt: cast(DART.minnow, [1.4, 3.2], [2.8, 6]),
    special: cast(DART.leech, [2.2, 5.5], [3.6, 9.5]),
    hit: BLAST.splash,
  },
  // The skeleton throws its bones.
  fighter: {
    rgb: [0.42, 0.8, 1],
    bolt: cast(DART.bone, [1.5, 4.8], [2.9, 7.6]),
    special: cast(DART.bone, [4.6, 12]),
    hit: BLAST.impact,
  },
  cage: {
    rgb: [0.36, 0.84, 1],
    bolt: cast(DART.rib, [1.6, 4.6], [2.4, 7]),
    special: cast(DART.rib, [5, 11]),
    hit: BLAST.impact,
  },
  storm: {
    rgb: [0.36, 0.68, 1],
    bolt: cast(DART.spark, [1.7, 5.5], [2.6, 9]),
    special: cast(DART.ball, [4.4, 7], [8, 12]),
    hit: BLAST.impact,
  },
  // The shell throws lumps of itself, lit from inside.
  heavy: {
    rgb: [0.5, 1, 0.42],
    bolt: cast(DART.slug, [1.9, 3.8], [2.7, 5.6]),
    special: cast(DART.coal, [3.4, 7], [4.2, 8.6]),
    hit: BLAST.impact,
  },
  furnace: {
    rgb: [0.3, 1, 0.62],
    bolt: cast(DART.coal, [3.8, 7.6], [5.4, 11]),
    special: cast(DART.coal, [9.5, 19]),
    hit: BLAST.impact,
  },
  reef: {
    rgb: [0.3, 1, 0.58],
    bolt: cast(DART.coral, [1.7, 3.4], [3, 5]),
    special: cast(DART.coral, [3, 5]),
    hit: BLAST.splash,
  },
  // The beetle stings.
  interceptor: {
    rgb: [0.55, 1, 0.5],
    bolt: cast(DART.sting, [1.1, 5.4], [2.1, 9.2]),
    special: cast(DART.lance, [2.2, 13], [2.8, 16]),
    hit: BLAST.slash,
  },
  needle: {
    rgb: [0.4, 0.95, 1],
    bolt: cast(DART.lance, [3.4, 15], [6.4, 28]),
    special: cast(DART.lance, [3, 15]),
    hit: BLAST.slash,
  },
  sickles: {
    rgb: [0.36, 0.7, 1],
    bolt: cast(DART.sickle, [4.6, 4.6], [6.4, 6.4]),
    special: cast(DART.sickle, [10, 10]),
    hit: BLAST.slash,
  },
};

/** A blue that a yellow enemy shot never comes near (test/palette.test.ts). */
export const SAFE_FIRE: ShotArt["rgb"] = [0.35, 0.65, 1];
export const gunRgb = (arm: Arm) => either(ART[arm].rgb, SAFE_FIRE);

const castOf = ({ arm, special }: ShotLook): Cast =>
  special ? ART[arm].special : ART[arm].bolt;

/** A path takes over at about level 3, so the gun of a bare hull has all of its
 * size by then. */
const FULL_AT = 3;

const sizeOf = (look: ShotLook): Size => {
  const { from, to } = castOf(look);
  const full = isPath(look.arm) ? MAX_WEAPON : FULL_AT;
  const grown = Math.min(1, (look.level - 1) / (full - 1));
  return [
    from[0] + (to[0] - from[0]) * grown,
    from[1] + (to[1] - from[1]) * grown,
  ];
};

const ALPHA = 0.85;
/** Gens in which a bolt that falls short goes out. */
const FADE_GENS = 6;
/** Cells from the hull at which the near edge of a bolt is fully lit. */
const CLEAR = 9;

/** Blades are wide and many, so they go dim on their way: from here to there,
 * down to this share of their light. */
const DIM = { from: 45, to: 120, least: 0.42 };

const dimmed = (away: number): number => {
  const gone = clamp01((away - DIM.from) / (DIM.to - DIM.from));
  return 1 - (1 - DIM.least) * gone;
};

/** Ribs and blades curve to one side: which one this bolt shows. */
const sideOf = ({ angle, traits }: Bullet): number =>
  Math.sign(traits?.curl ?? Math.sin(angle)) || 1;

/** `away` is how far it is from the hull, in cells of a hull of plain size: a
 * shot lights up, and a long one stretches, as it leaves the gun, so it never
 * covers the ship. */
export const drawPilotShot = (
  push: PushFn,
  bolt: Bullet,
  look: ShotLook,
  cellPx: number,
  cellPy: number,
  away = Number.POSITIVE_INFINITY,
): void => {
  const [wide, long] = sizeOf(look);
  const { dart } = castOf(look);
  const lit =
    Math.min(1, bolt.life / FADE_GENS, (away / (CLEAR + wide)) ** 2) *
    (dart === DART.sickle ? dimmed(away) : 1);
  push(
    (bolt.x + 0.5) * cellPx,
    (bolt.y + 0.5) * cellPy,
    wide * sideOf(bolt) * cellPx,
    Math.min(long, away) * cellPy,
    bolt.angle,
    SHAPE.dart,
    [...gunRgb(look.arm), ALPHA * lit],
    dart * 8 + look.level + ((bolt.id * 0.618) % 1) * 0.98,
  );
};

const HIT_MS = 210;
const FLASH_MS = 110;

/** What a flash or a hit of this gun throws out, for how long and how far. A
 * shell keeps the fire and the reach of its blast. */
export const pilotBlast = (kind: number, look: ShotLook) => {
  const { arm, level, special } = look;
  const lit = (alpha: number): Rgba => [...gunRgb(arm), alpha];
  const [wide] = sizeOf(look);
  if (kind === BURST_DETONATION) return { tint: lit(0.8) };
  if (kind === BURST_IMPACT)
    return {
      blast: ART[arm].hit,
      reach: Math.min(18, 5 + 1.8 * wide),
      life: HIT_MS,
      tint: lit(1),
    };
  // All barrels flash at once, so each gives a share of the light.
  const { barrels } = gunFor(arm, level);
  return {
    blast: BLAST.flare,
    reach: Math.min(15, 4 + 2.5 * wide),
    life: FLASH_MS,
    tint: lit(special ? 1 : Math.min(1, 1.6 / Math.sqrt(barrels.length))),
  };
};
