// view: field hazards + pickups — asteroids, mines, shrapnel and
// power-ups. Pure — reads world, animation is derived from `now`.

import { clamp01 } from "~/engine/physics";
import { SHAPE } from "~/render/sprites";
import {
  type Asteroid,
  CORE_KIND,
  type Scenery,
  type World,
  XP_ORB_KIND,
} from "~/world";
import { finds, shaded } from "~/world/gaze";
import { MINE_RADIUS, SHRAPNEL_LIFE } from "~/world/tuning";
import { MAX_ROCKS, ROCK_LAYOUT } from "./frame";
import type { PushFn } from "./push";

export const PICKUP_RGB: readonly (readonly [number, number, number])[] = [
  [0.38, 0.92, 0.62], // 0 health, and the light of all that heals
  [0.4, 0.78, 1.0],
  [1.0, 0.8, 0.35],
  [1.0, 0.5, 0.15],
  [0.4, 0.95, 1.0],
  [1.0, 0.85, 0.3],
  [0.45, 0.52, 1.0], // 6 cloak — indigo, clear of the violet enemy shots
  [0.74, 0.86, 1.0], // 7 force field — pale steel
  [1.0, 0.65, 0.1], // 8 fuel cell — amber
  [0.25, 0.92, 0.75], // 9 muster — teal
  [0.55, 0.85, 1.0], // 10 drones — sky blue
  [1.0, 0.92, 0.35], // 11 XP orb — bright gold (center pad fountain)
  [0.62, 0.9, 1.0], // 12 sigil — moonlight
  [0.45, 1.0, 0.88], // 13 core — the cool light of the pilot's own fire
];

const ROCK_GENS = 24;
/** The rocks of the halfway fight grow out of its edges. The sim has no age for
 * a rock, so only the first ones do. */
const rockGrown = ({ flip }: World): number => {
  if (flip?.phase !== "fight") return 1;
  const left = 1 - clamp01((flip.gens + 1) / ROCK_GENS);
  return 1 - left * left;
};

/** What the rock of a belt is made of (`stuff` in rock.wgsl), and its colour. */
interface RockStuff {
  readonly stuff: number;
  readonly rgb: readonly [number, number, number];
}
const GREY: RockStuff = { stuff: 0, rgb: [0.52, 0.53, 0.6] };
export const BELT_ROCK = {
  boneyard: { stuff: 1, rgb: [0.62, 0.52, 0.41] }, // stone that has bones in it
  trench: { stuff: 2, rgb: [0.5, 0.76, 0.86] }, // ice
  womb: { stuff: 3, rgb: [0.66, 0.56, 0.52] }, // what the flesh has turned to stone
} as const satisfies Partial<Record<Scenery, RockStuff>>;
export const beltRock = (world: World): RockStuff => {
  const at = world.config.run?.stage?.scenery;
  return at && at !== "court" ? BELT_ROCK[at] : GREY;
};

/** How hot the light of the eye has made a rock, 0..1. It ends in dust. */
const heatOf = ({ looks = [], asteroids }: World, r: Asteroid): number =>
  looks
    .filter((l) => finds(l, r.x, r.size) && !shaded(asteroids.items, r))
    .reduce((hot, { t, warn }) => Math.max(hot, clamp01(t / warn) ** 2), 0);

// Drifting asteroids are drawn by the 3D mesh pass (rockInstances), not the
// sprite pass. Pack a per-rock transform: screen center, pixel radius, a
// 3-axis tumble (rz reuses the sim spin; rx/ry animate off the clock), and a
// grey base that reddens as the rock loses integrity.
export function drawRocks(
  rockInstances: Float32Array<ArrayBuffer>,
  cellPx: number,
  cellPy: number,
  now: number,
  world: World,
): number {
  let rockCount = 0;
  const grown = rockGrown(world);
  const belt = beltRock(world);
  for (const rock of world.asteroids.items) {
    if (rockCount >= MAX_ROCKS) break;
    const frac = clamp01(rock.hp / Math.max(1, rock.maxHp));
    const o = rockCount * ROCK_LAYOUT.floats;
    const R = ROCK_LAYOUT.idx;
    const { stuff, rgb } = rock.moored ? belt : GREY;
    const tumble = rock.moored ? 0 : now; // a belt stands still
    rockInstances[o + R.cx] = (rock.x + 0.5) * cellPx;
    rockInstances[o + R.cy] = (rock.y + 0.5) * cellPy;
    rockInstances[o + R.radius] = rock.size * grown * cellPx;
    rockInstances[o + R.rx] = tumble * 0.0006 + rock.id * 1.3;
    rockInstances[o + R.ry] = tumble * 0.0009 + rock.id * 2.1;
    rockInstances[o + R.rz] = rock.spin; // sim tumble
    rockInstances[o + R.stuff] = stuff;
    rockInstances[o + R.r] = rgb[0] + (1 - frac) * 0.28; // reddens when hurt
    rockInstances[o + R.g] = rgb[1] - (1 - frac) * 0.08;
    rockInstances[o + R.b] = rgb[2] - (1 - frac) * 0.18;
    rockInstances[o + R.damage] = Math.max(1 - frac, heatOf(world, rock));
    rockCount++;
  }
  return rockCount;
}

/** A stable 0..1 phase per entity, kept under 1 so it never spills into the
 * whole part of a shape's `layer`. */
const phaseOf = (id: number): number => ((id * 0.618) % 1) * 0.98;

/** Half-extent (cells) of a mine's quad, which shows how near it lets a ship. */
const MINE_SIZE = MINE_RADIUS / 1.1;

// Proximity mines: a shut seed in the team's colour, then a staring urchin once
// it is armed.
export function drawMines(
  push: PushFn,
  cellPx: number,
  cellPy: number,
  world: World,
) {
  for (const m of world.mines.items) {
    push(
      (m.x + 0.5) * cellPx,
      (m.y + 0.5) * cellPy,
      MINE_SIZE * cellPx,
      MINE_SIZE * cellPy,
      m.spin,
      SHAPE.urchin,
      [m.rgb[0], m.rgb[1], m.rgb[2], 1],
      (m.arm <= 0 ? 1 : 0) + phaseOf(m.id),
    );
  }
}

// Shrapnel fragments — now drawn in 3D rock pass as tiny spinning, cooling rock chips.
/**
 * Shrapnel fills whatever rock budget the asteroids left. `detail` (0..1, the
 * graphics tier's particle knob) trims that leftover — asteroids are gameplay
 * and always draw in full, debris is garnish.
 */
export function drawShrapnel(
  rockInstances: Float32Array<ArrayBuffer>,
  rockCount: number,
  cellPx: number,
  cellPy: number,
  now: number,
  world: World,
  detail = 1,
): number {
  const cap = rockCount + Math.round((MAX_ROCKS - rockCount) * detail);
  for (const f of world.projectiles.items) {
    if (rockCount >= cap) break;
    const o = rockCount * ROCK_LAYOUT.floats;
    const R = ROCK_LAYOUT.idx;
    rockInstances[o + R.cx] = (f.x + 0.5) * cellPx;
    rockInstances[o + R.cy] = (f.y + 0.5) * cellPy;
    // Radius of shrapnel: make them small rock fragments
    rockInstances[o + R.radius] = 1.0 * cellPx;
    // rx and ry tumble over time, rz matches the sim spin
    rockInstances[o + R.rx] = now * 0.0012 + f.id * 1.7;
    rockInstances[o + R.ry] = now * 0.0016 + f.id * 2.5;
    rockInstances[o + R.rz] = f.spin;
    rockInstances[o + R.stuff] = GREY.stuff;

    // Shrapnel is hot when born (glowing orange) and cools down to grey rock color
    const ageFrac = clamp01(f.life / SHRAPNEL_LIFE); // 1 fresh, 0 dying
    const rVal = 0.52 + ageFrac * 0.28; // starts at 0.8 (hot), cools to 0.52 (grey)
    const gVal = 0.53 - ageFrac * 0.08; // starts at 0.45, cools to 0.53
    const bVal = 0.6 - ageFrac * 0.18; // starts at 0.42, cools to 0.60

    rockInstances[o + R.r] = rVal;
    rockInstances[o + R.g] = gVal;
    rockInstances[o + R.b] = bVal;
    rockInstances[o + R.damage] = ageFrac;

    rockCount++;
  }
  return rockCount;
}

const RELIC_SIZE = 10; // cells, halo included; the bones close at about 8
const XP_SIZE = 5.5;
const CORE_SIZE = 15; // the one that a pilot must not miss

const SIZE_OF: Partial<Record<number, number>> = {
  [XP_ORB_KIND]: XP_SIZE,
  [CORE_KIND]: CORE_SIZE,
};

// Pickups: a glowing organ clasped by bone, one organ per kind (`relic` in
// overlay.wgsl), so a pilot can tell them apart without the colour.
export function drawPickups(
  push: PushFn,
  cellPx: number,
  cellPy: number,
  now: number,
  world: World,
) {
  for (const pk of world.pickups.items) {
    const [r, g, b] = PICKUP_RGB[pk.kind] ?? PICKUP_RGB[0];
    const size = SIZE_OF[pk.kind] ?? RELIC_SIZE;
    push(
      (pk.x + 0.5) * cellPx,
      (pk.y + 0.5 + Math.sin(now / 300 + pk.bob) * 0.8) * cellPy,
      size * cellPx,
      size * cellPy,
      0,
      SHAPE.relic,
      [r, g, b, 1],
      pk.kind + phaseOf(pk.id),
    );
  }
}

/** The ships that carry a core. */
export const carriersOf = ({ stageDrops }: World): ReadonlySet<number> =>
  new Set(stageDrops.flatMap((d) => (d.kind === CORE_KIND ? d.ids : [])));

const CARRIED_SIZE = 2.4;

/** The core shines through the ships that carry it, on the beat it keeps when
 * it lies free, so the pilot sees which formation must not get away. */
export function drawCarried(
  push: PushFn,
  cellPx: number,
  now: number,
  world: World,
) {
  const [r, g, b] = PICKUP_RGB[CORE_KIND];
  const carriers = carriersOf(world);
  const beat = 0.5 + 0.5 * Math.sin(now * 0.0042);
  const size = CARRIED_SIZE * (0.8 + 0.4 * beat) * cellPx;
  for (const s of world.ships.items) {
    if (!carriers.has(s.id)) continue;
    push(
      (s.x + 0.5) * cellPx,
      (s.y + 0.5) * cellPx,
      size,
      size,
      0,
      SHAPE.solid,
      [r, g, b, 0.9],
    );
  }
}
