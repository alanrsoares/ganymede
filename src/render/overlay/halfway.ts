// view: how the arena of the halfway fight closes, and opens again
// (world/flip.ts). A sign burns on the floor, a ring of light runs out from it to
// the four edges, and each ship of the ambush comes out of a seal. All of it is
// read from the beat, so a run that is resumed in it draws the same picture.

import { clamp01 } from "~/engine/physics";
import { seen } from "~/render/palette";
import { SHAPE, SIGN } from "~/render/sprites";
import {
  ARENA,
  FLIP_HALT_GENS,
  type FlipState,
  type LightCycle,
  scrollSpeed,
  syncField,
  type World,
} from "~/world";
import { flipStep } from "~/world/flip";
import { drawStations, type StationRows, wardSize } from "./field";
import { ROCK_LAYOUT } from "./frame";
import type { PushFn, Rgba } from "./push";
import { drawSeal } from "./rites";

export interface Look {
  /** Nothing runs or flows, for a pilot who asked for less motion. */
  readonly still: boolean;
  /** Without the ring, the light comes up everywhere at once. */
  readonly ring: boolean;
}

/** The last gen of the brake: on the next one the arena is up. */
const LAST = FLIP_HALT_GENS - 1;
const RISE_GENS = 12; // for a station, once the ring has passed it
const SINK_GENS = 24;
const OUT_GENS = 15; // the edges are shut again at once, so their light goes fast
const COOL_GENS = 36; // the sign goes out in the first part of the fight
const SIGN_SHARE = 0.42; // its reach, as a share of the shorter side
const SIGN_RGB = [1, 0.78, 0.45] as const;
const SEAL_REACH = 12; // cells; ships of a formation stand 22 apart
const SEAL_GENS = 28; // the seal is whole by then, and opens
const SEAL_FLARE = 26;
const HATCH_GENS = 12; // the ship is whole when the fight can touch it
const EDGE_DEPTH = 16; // cells, each way; as in overlay.wgsl
const PARTS_AT = 45; // cells from an edge at which it starts to part

const smooth = (t: number): number => {
  const k = clamp01(t);
  return k * k * (3 - 2 * k);
};

/** Gens since the brake began. */
const sinceBrake = ({ phase, gens }: FlipState): number =>
  phase === "halt" ? gens : FLIP_HALT_GENS + gens;

/** Cells of stage between the window and where it stands in the fight. */
const toRest = (world: World, flip: FlipState): number => {
  const { phase, gens } = flip;
  if (phase === "fight") return 0;
  const braking = phase === "halt";
  const [from, to] = braking ? [gens + 1, LAST] : [1, gens];
  let cells = 0;
  for (let g = from; g <= to; g++)
    cells += scrollSpeed({ ...world, flip: { ...flip, gens: g } });
  return braking ? -cells : cells;
};

/** `read`, with the field as it stands in the fight: the window slides up to the
 * floor of the arena and away from it, so what lies there must not. */
const inFight = <T>(
  world: World,
  flip: FlipState,
  read: (rest: World) => T,
): T => {
  const rest: World = {
    ...world,
    scrollY: world.scrollY + toRest(world, flip),
    flip: { ...flip, phase: "fight" },
  };
  syncField(rest);
  const out = read(rest);
  syncField(world);
  return out;
};

/** The ambush where the fight puts it. The sim itself plants it, in a world that
 * is not kept, so the two cannot differ. */
const planted = (world: World, flip: FlipState): readonly LightCycle[] =>
  inFight(world, flip, (rest) => {
    const brake: FlipState = { ...flip, phase: "halt", gens: LAST, ids: [] };
    // Without its run, or a run that is lost in the beat plants nothing.
    const open = flipStep({ ...rest, run: null, flip: brake }, 1);
    return open.ships.items.filter((s) => open.flip?.ids.includes(s.id));
  });

export interface Hatching {
  readonly ships: readonly LightCycle[];
  /** Share of their size. */
  readonly grown: number;
}

/** The ships of the ambush that still come out of their seals. */
export const hatching = (world: World): Hatching => {
  const { flip } = world;
  const from = LAST - HATCH_GENS;
  if (flip?.phase !== "halt" || flip.gens <= from)
    return { ships: [], grown: 0 };
  return {
    ships: planted(world, flip).map((s) => ({ ...s, color: seen(s.color) })),
    grown: smooth((flip.gens - from) / HATCH_GENS),
  };
};

/** The seals that the ambush comes out of. */
export const drawAmbushSeals = (
  push: PushFn,
  cell: number,
  world: World,
): void => {
  const { flip } = world;
  if (!flip || flip.phase === "resume") return;
  const since = sinceBrake(flip);
  const flare = (since - SEAL_GENS) / SEAL_FLARE;
  if (flare >= 1) return;
  const layer = flare < 0 ? since / SEAL_GENS : 1 + flare;
  const style = { reach: SEAL_REACH, alpha: smooth(since / 6) };
  for (const ship of planted(world, flip))
    drawSeal(push, cell, ship, layer, style);
};

/** The middle of the field, and how far off its corners are. */
const middle = () => ({
  mx: ARENA.x0 + ARENA.w / 2,
  my: ARENA.y0 + ARENA.h / 2,
  corner: Math.hypot(ARENA.w, ARENA.h) / 2,
});

/** Cells that the ring has run. It meets the corners as the window stops. */
const ringAt = (flip: FlipState): number =>
  (middle().corner * sinceBrake(flip)) / LAST;

/** How far a station stands at a place: up as the ring passes it, and down once
 * the window moves on. */
const riseOf = (flip: FlipState): ((x: number, y: number) => number) => {
  if (flip.phase === "resume") {
    const left = 1 - smooth(flip.gens / SINK_GENS);
    return () => left;
  }
  const { mx, my, corner } = middle();
  const width = (corner * RISE_GENS) / LAST;
  const ring = ringAt(flip);
  return (x, y) => smooth((ring - Math.hypot(x - mx, y - my)) / width);
};

/** How much light the edges have. */
const litOf = ({ phase, gens }: FlipState, { ring }: Look): number => {
  if (phase === "resume") return clamp01(1 - gens / OUT_GENS);
  return ring || phase === "fight" ? 1 : smooth((gens - 10) / 20);
};

/** The four edges: light with gaps in it, which flows out over them. It parts
 * where the pilot comes near, and at the same place across the field, where the
 * pilot would come out. */
const drawEdges = (
  push: PushFn,
  cell: number,
  world: World,
  flip: FlipState,
  look: Look,
): void => {
  const lit = litOf(flip, look);
  if (lit <= 0) return;
  const { mx, my, corner } = middle();
  const ring = look.ring ? ringAt(flip) : 2 * corner;
  const pilot = world.ships.items.find((s) => s.id === world.controlledShipId);
  const edge = (dx: number, dy: number, half: number, long: number) => {
    const run = Math.sqrt(Math.max(0, ring * ring - half * half));
    const [x, y] = [mx + dx * half, my + dy * half];
    const [ox, oy] = pilot ? [pilot.x - x, pilot.y - y] : [half, half];
    const off = Math.abs(dx ? ox : oy);
    const near = smooth(1 - Math.min(off, 2 * half - off) / PARTS_AT);
    const turn = Math.atan2(-dx, -dy); // its own -y points out of the field
    const along = (ox * Math.cos(turn) - oy * Math.sin(turn)) / long;
    push(
      x * cell,
      y * cell,
      wardSize(long, cell),
      wardSize(EDGE_DEPTH, cell),
      turn,
      SHAPE.sign,
      [along, near, run / long, lit],
      SIGN.edge + long / 1024 + (look.still ? 0.5 : 0),
    );
  };
  const [w, h] = [ARENA.w / 2, ARENA.h / 2];
  edge(0, -1, h, w);
  edge(0, 1, h, w);
  edge(-1, 0, w, h);
  edge(1, 0, w, h);
};

/** The sign that burns, and the ring that runs out from it. */
const drawSign = (
  push: PushFn,
  cell: number,
  flip: FlipState,
  look: Look,
): void => {
  if (flip.phase === "resume") return;
  const since = sinceBrake(flip);
  const { mx, my } = middle();
  const [w, h] = [ARENA.w / 2, ARENA.h / 2];
  const draw = (reach: number, color: Rgba, layer: number) => {
    const size = wardSize(reach, cell);
    push(mx * cell, my * cell, size, size, 0, SHAPE.sign, color, layer);
  };
  const cool = 1 - (since - FLIP_HALT_GENS) / COOL_GENS;
  const burnt = look.still ? 1 : since / LAST;
  const shown = Math.min(1, cool, look.still ? smooth(since / 20) : 1);
  if (shown > 0)
    draw(
      SIGN_SHARE * 2 * Math.min(w, h),
      [...SIGN_RGB, shown],
      SIGN.elder + Math.min(0.999, burnt),
    );
  const ring = ringAt(flip);
  if (look.ring && flip.phase === "halt" && ring > 0)
    draw(ring, [w / ring, h / ring, 0, 1], SIGN.ring + ring / 1024);
};

/** The floor of the arena while the beat is up, and the stations on it. */
export const drawHalfway = (
  push: PushFn,
  rows: StationRows,
  cell: number,
  now: number,
  world: World,
  flip: FlipState,
  look: Look,
) =>
  inFight(world, flip, (rest) => {
    drawSign(push, cell, flip, look);
    drawEdges(push, cell, world, flip, look);
    const rise = riseOf(flip);
    const rising: PushFn = (x, y, hx, hy, rot, shape, [r, g, b, a], layer) => {
      const k = rise(x / cell, y / cell);
      if (k > 0)
        push(x, y, hx * k, hy * k, rot, shape, [r, g, b, a * k], layer);
    };
    const counts = drawStations(rising, rows, cell, now, rest);
    const grow = (row: Float32Array, count: number) => {
      const { cx, cy, radius } = ROCK_LAYOUT.idx;
      for (let o = 0; o < count * ROCK_LAYOUT.floats; o += ROCK_LAYOUT.floats)
        row[o + radius] *= rise(row[o + cx] / cell, row[o + cy] / cell);
    };
    grow(rows.baseInstances, counts.baseCount);
    grow(rows.centerPadInstances, counts.centerPadCount);
    return counts;
  });
