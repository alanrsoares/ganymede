// Belts of rock lie across the aisle (docs/stages.md). The pilot shoots a way
// through, or flies to one of the ways that are open. A rock of a belt stands
// still. It breaks on a pilot who touches it, so a belt costs one hit and never
// holds a ship against an edge.
//
// The script says where the ways are, so they are the same in each run. Only the
// shape of the rocks comes from the seed.

import { nextRange, type Seed } from "~/engine/rng";
import { iceShuts } from "./breath";
import { SCROLL_FIELD_W } from "./scroll";
import { ASTEROID_VARIANTS, asteroidHp } from "./tuning";
import type { Asteroid, StageBelt, World } from "./types";

/** Cells between the rocks on the two sides of a way that is open. */
export const WAY = 56;
/** Two neighbours are this share of their size apart, so no way looks open that
 * is not. */
const PACKED = 0.92;
const ROW = 1.5;

interface Piece {
  readonly from: number;
  readonly to: number;
  readonly slide: number;
}

/** What lies between the ways, from wall to wall. The two ends of a belt that
 * breathes go on behind the walls, or its breath would open a way there. */
const piecesOf = ({ ways, size, breathes }: StageBelt): readonly Piece[] => {
  const past = size + (breathes ? WAY : 0);
  const edges = [
    -past,
    ...ways.flatMap((x) => [x - WAY / 2, x + WAY / 2]),
    SCROLL_FIELD_W + past,
  ];
  return Array.from({ length: ways.length + 1 }, (_, i) => {
    const end = i === 0 ? 1 : i === ways.length ? -1 : 0;
    const slide = breathes ? end * WAY : 0;
    return { from: edges[i * 2], to: edges[i * 2 + 1], slide };
  });
};

/** One row of a piece. The rocks at its ends touch the ways, and those of every
 * second row lie over the joints of the row below. */
const rowOf = (
  { from, to, slide }: Piece,
  size: number,
  row: number,
): { x: number; slide: number }[] => {
  const long = to - from - 2 * size;
  const steps = Math.max(1, Math.ceil(long / (2 * size * PACKED)));
  const odd = row % 2;
  return Array.from({ length: steps + 1 - odd }, (_, i) => ({
    x: from + size + ((i + odd / 2) * long) / steps,
    slide,
  }));
};

const rocksOf = (
  belt: StageBelt,
  world: World,
): [readonly Asteroid[], Seed] => {
  let { seed } = world;
  const roll = (lo: number, hi: number): number => {
    const [value, next] = nextRange(seed, lo, hi);
    seed = next;
    return value;
  };
  const shut = belt.breathes ? iceShuts(world) : 0;
  const rows = Array.from({ length: belt.rows }, (_, row) =>
    piecesOf(belt).flatMap((piece) => rowOf(piece, belt.size, row)),
  );
  const rocks = rows.flatMap((row, i) =>
    row.map((moored): Asteroid => {
      const size = belt.size * roll(0.9, 1);
      const hp = asteroidHp(belt.size);
      return {
        id: 0,
        x: moored.x + moored.slide * shut,
        y: -belt.at - belt.size * (1 + ROW * i + roll(0, 0.25)),
        vx: 0,
        vy: 0,
        spin: roll(0, 2 * Math.PI),
        spinRate: roll(-0.004, 0.004),
        curl: 0,
        size,
        variant: Math.floor(roll(0, ASTEROID_VARIANTS)),
        portalCooldown: 0,
        hp,
        maxHp: hp,
        moored,
      };
    }),
  );
  return [rocks, seed];
};

/** The rocks of a belt that breathes, where the ice has them after `steps`. */
export const drift = (
  { x, moored }: Asteroid,
  world: World,
  steps: number,
): number =>
  moored?.slide ? moored.x + moored.slide * iceShuts(world, steps) : x;

/** Lay the belt that this tick has reached, just over the top edge. */
export const beltStep = (before: World, after: World): World => {
  const belt = after.config.run?.stage?.belts?.find(
    ({ at }) => at > -before.scrollY && at <= -after.scrollY,
  );
  if (!belt) return after;
  const [rocks, seed] = rocksOf(belt, after);
  const { items, nextId } = after.asteroids;
  const fresh = rocks.map((r, i) => ({ ...r, id: nextId + i }));
  const asteroids = {
    items: [...items, ...fresh],
    nextId: nextId + fresh.length,
  };
  return { ...after, seed, asteroids };
};
