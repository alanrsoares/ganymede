// The picture of the halfway fight (render/overlay/halfway.ts). It shows what the
// sim does next, and nothing in it comes from one frame to the next.

import { afterEach, expect, test } from "bun:test";
import { spare, weave } from "~/gallery/autopilot";
import type { HullId } from "~/hull/ids";
import { createOverlay } from "~/render/overlay";
import {
  FLOATS_PER_INSTANCE,
  MAX_INSTANCES,
  ROCK_LAYOUT,
  SHIP_LAYOUT,
} from "~/render/overlay/frame";
import { hatching } from "~/render/overlay/halfway";
import { SHAPE, SIGN } from "~/render/sprites";
import { stageWindow } from "~/render/view";
import { type PackedRun, packRun, unpackRun } from "~/runtime/savedRun";
import {
  ARENA,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  FLIP_HALT_GENS,
  STAGES,
  setGridBounds,
  syncField,
  type World,
} from "~/world";
import { flyTo } from "../scripts/lib/moment";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const FIGHT_GENS = 70;
const QUAD = 1.1; // a sprite's quad is this much larger than its size
const ONE_GEN = 1.5; // cells that a ship of an ambush flies at most
type Place = readonly [name: string, moment: string, w: number, h: number];
const PLACES = STAGES.flatMap(({ flips = [] }, i) =>
  flips.flatMap(({ at }): Place[] => [
    [`stage ${i + 1}, wide`, `${i + 1}:${at - 5}c`, 1280, 800],
    [`stage ${i + 1}, phone`, `${i + 1}:${at - 5}c`, 390, 844],
  ]),
);
const PHONE = PLACES[1];

/** The beat, one world for each gen. The ambush falls after `FIGHT_GENS`. */
const beatOf = ([, moment, w, h]: Place) => {
  const run = flyTo(moment, stageWindow(w, h));
  const beat: World[] = [];
  let world = run.world;
  while (beat.length === 0 || world.flip) {
    if (world.flip) beat.push(world);
    const { flip, ships } = world;
    const over = flip?.phase === "fight" && flip.gens >= FIGHT_GENS;
    const items = ships.items.filter((s) => !over || !flip.ids.includes(s.id));
    world = weave(spare({ ...world, ships: { ...ships, items } }));
    if (world.run?.offer)
      world = { ...world, run: { ...world.run, offer: null } };
  }
  return { ...run, beat };
};

interface Spot {
  readonly x: number;
  readonly y: number;
}

interface Mark extends Spot {
  readonly shape: number;
  readonly layer: number;
  readonly size: number;
  readonly color: readonly number[];
}

const spots = (items: readonly Spot[]) =>
  items.map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`).sort();

/** How far the worst of `marks` stands from its ship, which has flown for one gen
 * when the fight shows it first. */
const farthest = (
  marks: readonly Spot[],
  ships: readonly Spot[],
  half = 0,
): number => {
  expect(marks).toHaveLength(ships.length);
  return Math.max(
    ...marks.map((m, i) =>
      Math.hypot(m.x - half - ships[i].x, m.y - half - ships[i].y),
    ),
  );
};

/** What the overlay draws of a world, in cells. */
const drawnOf = (world: World, detail = 1, still = false) => {
  syncField(world);
  const f = createOverlay(still).build({
    cellPx: 1,
    now: 500,
    world,
    showHp: false,
    detail,
  });
  const marks = Array.from({ length: f.count }, (_, i): Mark => {
    const at = i * FLOATS_PER_INSTANCE;
    const [x, y, size, , , shape, layer, , ...color] = f.instances.subarray(
      at,
      at + FLOATS_PER_INSTANCE,
    );
    return { x, y, size, shape, layer, color };
  });
  const { floats, idx } = ROCK_LAYOUT;
  const pad = f.stationBodies.indexOf("center");
  const onFloor = marks.filter(
    (m) => m.shape === SHAPE.ward || m.shape === SHAPE.vortex,
  );
  return {
    marks,
    signs: (kind: number) =>
      marks.filter(
        (m) => m.shape === SHAPE.sign && Math.floor(m.layer) === kind,
      ),
    /** The size of each station by its place. */
    stations: Object.fromEntries([
      ["pad", pad < 0 ? 0 : f.stations[pad * floats + idx.radius]],
      ...onFloor.map((m) => [spots([m])[0], m.size]),
    ]) as Record<string, number>,
    /** The size of each hull but the pilot's own, largest first. */
    hulls: Object.entries(f.ships.instances)
      .flatMap(([id, tiers]) =>
        tiers.flatMap((row, tier) =>
          Array.from(
            { length: f.ships.counts[id as HullId][tier] },
            (_, i) => row[i * SHIP_LAYOUT.floats + SHIP_LAYOUT.idx.radius],
          ),
        ),
      )
      .sort((a, b) => b - a),
    rocks: Array.from(
      { length: f.rockCount },
      (_, i) => f.rockInstances[i * floats + idx.radius],
    ),
  };
};

test("each stage with a halfway fight is in the list", () => {
  expect(PLACES).toHaveLength(6);
});

test.each(PLACES)(
  "%s: the seals burn where the ambush then stands",
  (name, moment, w, h) => {
    const { beat } = beatOf([name, moment, w, h]);
    const open = beat[FLIP_HALT_GENS];
    expect(open.flip).toMatchObject({ phase: "fight", gens: 0 });
    const ids = open.flip?.ids ?? [];
    const ambush = open.ships.items.filter((s) => ids.includes(s.id));
    expect(ambush.length).toBeGreaterThan(3);
    syncField(open);
    const { x0, w: wide } = ARENA;
    for (const world of beat.slice(1, FLIP_HALT_GENS + 10)) {
      const { marks } = drawnOf(world);
      const seals = marks.filter((m) => m.shape === SHAPE.seal);
      expect(farthest(seals, ambush, 0.5)).toBeLessThan(ONE_GEN);
      const gens =
        world.flip?.phase === "halt" ? world.flip.gens : FLIP_HALT_GENS;
      const shown = gens >= 6 ? 1 : 0.01;
      for (const { color, size } of seals) {
        expect(color[3]).toBeGreaterThanOrEqual(shown);
        expect(size).toBeGreaterThan(8);
      }
      // All of a seal shows, on a narrow screen also.
      for (const { x, size } of seals) {
        expect(x - size).toBeGreaterThanOrEqual(x0);
        expect(x + size).toBeLessThanOrEqual(x0 + wide);
      }
    }
    const { ships, grown } = hatching(beat[FLIP_HALT_GENS - 1]);
    expect(farthest(ships, ambush)).toBeLessThan(ONE_GEN);
    expect(grown).toBe(1);
    expect(hatching(beat[8]).ships).toEqual([]);
    expect(hatching(open).ships).toEqual([]);
  },
);

test("a picture of the beat leaves the field as it was", () => {
  for (const world of beatOf(PHONE).beat) {
    syncField(world);
    const before = { ...ARENA };
    drawnOf(world);
    expect({ ...ARENA }).toEqual(before);
  }
});

test("the edges light in the brake, stay lit, and go out as the window moves on", () => {
  const { beat } = beatOf(PHONE);
  const lit = beat.map((w) => drawnOf(w).signs(SIGN.edge));
  expect(lit[2].every(({ color }) => color[2] <= 0)).toBe(true);
  const fight = beat[FLIP_HALT_GENS + 5];
  syncField(fight);
  const { x0, y0, w, h } = ARENA;
  for (const edges of lit.slice(
    FLIP_HALT_GENS - 1,
    FLIP_HALT_GENS + FIGHT_GENS,
  )) {
    expect(edges).toHaveLength(4);
    // The ring has lit them from corner to corner.
    edges.forEach(({ color, size }, i) => {
      const side = (i < 2 ? w : h) / 2;
      expect(size * QUAD).toBeGreaterThanOrEqual(side);
      expect(color[2] * size * QUAD).toBeGreaterThan(side - 0.1);
      expect(color[3]).toBe(1);
    });
  }
  expect(spots(lit[FLIP_HALT_GENS + 5])).toEqual(
    spots([
      { x: x0 + w / 2, y: y0 },
      { x: x0 + w / 2, y: y0 + h },
      { x: x0, y: y0 + h / 2 },
      { x: x0 + w, y: y0 + h / 2 },
    ]),
  );
  expect(lit.at(-1)).toEqual([]);
});

test("each ship of the ambush grows out of its seal before the fight", () => {
  const { beat } = beatOf(PHONE);
  const alone = (i: number) => {
    const { ships, controlledShipId } = beat[i];
    const items = ships.items.filter((s) => s.id === controlledShipId);
    return drawnOf({ ...beat[i], ships: { ...ships, items } }).hulls;
  };
  const whole = alone(FLIP_HALT_GENS - 1);
  expect(whole).toHaveLength(beat[FLIP_HALT_GENS].flip?.ids.length ?? 0);
  const sizes = [23, 26, 29, 32, 35].map((i) => alone(i)[0] ?? 0);
  expect(sizes[0]).toBe(0);
  expect(sizes[1]).toBeLessThan(whole[0] / 2);
  expect(sizes).toEqual(sizes.toSorted((a, b) => a - b));
  // No step in size at the change to the fight.
  const { flip, ships } = beat[FLIP_HALT_GENS];
  const items = ships.items.filter(({ id }) => flip?.ids.includes(id));
  const fight = drawnOf({
    ...beat[FLIP_HALT_GENS],
    ships: { ...ships, items },
  }).hulls;
  expect(fight[0]).toBeCloseTo(whole[0], 1);
});

test("an edge swells near the pilot, and so does the place across the field", () => {
  const world = beatOf(PHONE).beat[FLIP_HALT_GENS + 5];
  syncField(world);
  const [x, y] = [ARENA.x0 + 1, ARENA.y0 + ARENA.h / 2 - 40];
  const items = world.ships.items.map((s) =>
    s.id === world.controlledShipId ? { ...s, x, y } : s,
  );
  const beside = { ...world, ships: { ...world.ships, items } };
  const edges = drawnOf(beside).signs(SIGN.edge);
  const near = edges.map(({ color }) => color[1]);
  expect(near.slice(0, 2)).toEqual([0, 0]);
  expect(Math.min(...near.slice(2))).toBeGreaterThan(0.95);
  // The two sides are turned opposite ways, so one place has two signs.
  const [left, right] = edges
    .slice(2)
    .map(({ color, size }) => color[0] * size * QUAD);
  expect([Math.abs(left), left + right]).toEqual([
    expect.closeTo(40, 3),
    expect.closeTo(0, 3),
  ]);
});

test("the stations and the rocks grow, and the stations sink again", () => {
  const { beat } = beatOf(PHONE);
  const drawn = beat.map((w) => drawnOf(w));
  const full = drawn[FLIP_HALT_GENS].stations;
  const names = Object.keys(full);
  expect(names).toHaveLength(6); // the pad and its circle, two gates, two pads
  // Between two frames a station grows by a small part of its size.
  const shares = drawn.map(({ stations }) =>
    names.map((name) => (stations[name] ?? 0) / full[name]),
  );
  shares.push(names.map(() => 0)); // the beat is over
  names.forEach((name, k) => {
    const steps = shares.map((at, i) =>
      Math.abs(at[k] - (shares[i - 1]?.[k] ?? 0)),
    );
    expect(Math.max(...steps), name).toBeLessThan(0.2);
  });

  const at = (i: number) => {
    const { items } = beat[i].asteroids;
    // Shrapnel comes after the rocks in the same row.
    return items.map(({ size }, k) => drawn[i].rocks[k] / size);
  };
  expect(at(FLIP_HALT_GENS).length).toBeGreaterThan(
    at(FLIP_HALT_GENS - 1).length,
  );
  expect(Math.max(...at(FLIP_HALT_GENS))).toBeLessThan(0.15);
  expect(Math.min(...at(FLIP_HALT_GENS + 30))).toBeCloseTo(1, 5);
});

test("the ring is for full motion on a fast machine", () => {
  const world = beatOf(PHONE).beat[20];
  const ringOf = (detail: number, still: boolean) =>
    drawnOf(world, detail, still).signs(SIGN.ring).length;
  expect(ringOf(1, false)).toBe(1);
  expect(ringOf(0.25, false)).toBe(0);
  expect(ringOf(1, true)).toBe(0);
  // The edges say that they are still: half a unit more in their layer.
  const [edge] = drawnOf(world, 1, true).signs(SIGN.edge);
  expect(edge.layer - SIGN.edge).toBeGreaterThan(0.5);
});

test("a run that is lost in the beat keeps its seals and its edges", () => {
  const { beat } = beatOf(PHONE);
  for (const world of [beat[30], beat[FLIP_HALT_GENS + 5]]) {
    const { run } = world;
    const over = { ...world, run: run && { ...run, over: true } };
    const shapes = (w: World) =>
      drawnOf(w).marks.filter(
        (m) => m.shape === SHAPE.seal || m.shape === SHAPE.sign,
      );
    expect(shapes(over)).toEqual(shapes(world));
    expect(hatching(over)).toEqual(hatching(world));
  }
});

test("a run that is resumed in the beat draws the same picture", () => {
  const { beat, launched } = beatOf(PHONE);
  for (const at of [12, 30, FLIP_HALT_GENS + 6, beat.length - 20]) {
    const world = { ...beat[at], bursts: { ...beat[at].bursts, items: [] } };
    const back = unpackRun(packRun({ world, launched })) as PackedRun;
    expect(drawnOf(back.world)).toMatchObject({
      marks: drawnOf(world).marks,
      stations: drawnOf(world).stations,
    });
  }
});

test("the beat does not fill the sprite row", () => {
  const most = Math.max(
    ...beatOf(PLACES[0]).beat.map((w) => drawnOf(w).marks.length),
  );
  expect(most).toBeLessThan(MAX_INSTANCES / 2);
});
