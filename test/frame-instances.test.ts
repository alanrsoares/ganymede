// FrameInstances projection tests: the overlay → renderer seam is a plain
// value, so the whole World → instance-buffer projection runs under bun:test
// with no GPUDevice. A seeded World ticked N times must pack deterministic,
// cap-respecting, correctly ordered instance data.

import { expect, test } from "bun:test";
import { HULL_TIERS, SHIP_CLASSES } from "~/hull/catalog";
import type { Gear } from "~/hull/gear";
import { createOverlay } from "~/render/overlay";
import {
  FLOATS_PER_INSTANCE,
  type FrameInstances,
  MAX_BASES,
  MAX_CENTER_PADS,
  MAX_INSTANCES,
  MAX_MESH_SHIPS,
  MAX_PLUMES,
  MAX_ROCKS,
  MAX_SHIELDS,
  PLUME_LAYOUT,
  ROCK_LAYOUT,
  SHIELD_LAYOUT,
  SHIP_LAYOUT,
} from "~/render/overlay/frame";
import { fieldViewport } from "~/render/view";
import { ARENA, initWorld, setOrbitPhase, update } from "~/world";
import { growGear } from "~/world/gear";

const NOW = 5000;

// A seeded World ticked N times, projected through a fresh overlay.
const buildFrame = (
  seed: number,
  steps: number,
  detail?: number,
): FrameInstances => {
  let w = initWorld(seed);
  w = update({ kind: "tick", steps, now: NOW }, w);
  setOrbitPhase(w.age);
  return createOverlay().build({
    cellPx: fieldViewport(1280, 720, ARENA.w, ARENA.h).scale,
    now: NOW,
    world: w,
    showHp: true,
    detail,
  });
};

test("buffers are sized by the caps and layouts", () => {
  const f = buildFrame(42, 30);
  expect(f.instances.length).toBe(MAX_INSTANCES * FLOATS_PER_INSTANCE);
  expect(f.rockInstances.length).toBe(MAX_ROCKS * ROCK_LAYOUT.floats);
  expect(f.shieldInstances.length).toBe(MAX_SHIELDS * SHIELD_LAYOUT.floats);
  expect(f.baseInstances.length).toBe(MAX_BASES * ROCK_LAYOUT.floats);
  expect(f.centerPadInstances.length).toBe(
    MAX_CENTER_PADS * ROCK_LAYOUT.floats,
  );
  for (const cls of SHIP_CLASSES) {
    expect(f.ships.instances[cls].length).toBe(HULL_TIERS.length);
    for (const tier of HULL_TIERS) {
      expect(f.ships.instances[cls][tier].length).toBe(
        MAX_MESH_SHIPS * SHIP_LAYOUT.floats,
      );
    }
  }
  expect(f.ships.plumes.length).toBe(MAX_PLUMES * PLUME_LAYOUT.floats);
});

test("counts stay within their caps and reflect the seeded field", () => {
  const f = buildFrame(42, 30);
  expect(f.count).toBeGreaterThan(0);
  expect(f.count).toBeLessThanOrEqual(MAX_INSTANCES);
  // A fresh world seeds NUM_ASTEROIDS rocks and an initial fleet.
  expect(f.rockCount).toBeGreaterThan(0);
  expect(f.rockCount).toBeLessThanOrEqual(MAX_ROCKS);
  expect(f.shieldCount).toBeLessThanOrEqual(MAX_SHIELDS);
  expect(f.baseCount).toBeGreaterThan(0);
  expect(f.baseCount).toBeLessThanOrEqual(MAX_BASES);
  expect(f.centerPadCount).toBeLessThanOrEqual(MAX_CENTER_PADS);
  let hullCount = 0;
  for (const cls of SHIP_CLASSES) {
    for (const tier of HULL_TIERS) {
      expect(f.ships.counts[cls][tier]).toBeLessThanOrEqual(MAX_MESH_SHIPS);
      hullCount += f.ships.counts[cls][tier];
    }
  }
  expect(hullCount).toBeGreaterThan(0);
  expect(f.ships.plumeCount).toBeLessThanOrEqual(MAX_PLUMES);
});

test("portals pack first so the renderer can draw them under the 3D passes", () => {
  const f = buildFrame(7, 12);
  expect(f.portalCount).toBeGreaterThan(0);
  expect(f.portalCount).toBeLessThan(f.count);
  // Every leading (portal) sprite record carries a real quad half-size.
  for (let i = 0; i < f.portalCount; i++) {
    expect(f.instances[i * FLOATS_PER_INSTANCE + 2]).toBeGreaterThan(0);
  }
});

test("the pilot packs after the other ships, so they can not cover it", () => {
  const w = initWorld(7);
  const [first, ...rest] = w.ships.items;
  const at = (gear: Gear | undefined) => {
    const { instances, topStart, ships } = createOverlay().build({
      cellPx: 2,
      now: NOW,
      world: {
        ...w,
        controlledShipId: first.id,
        ships: { ...w.ships, items: [{ ...first, gear }, ...rest] },
      },
      showHp: true,
    });
    return { ...ships, sprites: instances, topStart };
  };
  const flown = at(growGear(first, undefined, 1));
  expect(flown.pilotSprites).toBeLessThan(flown.topStart);
  expect(flown.pilotPlumes).toBeLessThan(flown.plumeCount);
  const x = flown.sprites[flown.pilotSprites * FLOATS_PER_INSTANCE];
  expect(Math.abs(x - first.x * 2)).toBeLessThan(10);
  // With no hull of its own it is one of the others, and so are its sprites.
  const bare = at(undefined);
  expect(bare.pilotSprites).toBe(bare.topStart);
  expect(bare.pilotPlumes).toBe(bare.plumeCount);
});

test("the pilot has no bubble at rest, so its grown hull stays in sight", () => {
  const w = initWorld(7);
  const [first] = w.ships.items;
  const gear = growGear(first, null, 1);
  const bubbles = (controlledShipId: number | null, hitFlash = 0): number =>
    createOverlay().build({
      cellPx: 2,
      now: NOW,
      world: {
        ...w,
        controlledShipId,
        ships: {
          ...w.ships,
          items: [{ ...first, gear, shield: 1, maxShield: 1, hitFlash }],
        },
      },
      showHp: true,
    }).shieldCount;
  expect(bubbles(first.id)).toBe(0);
  expect(bubbles(first.id, 5)).toBe(1);
  expect(bubbles(null)).toBe(1); // a ship that was let go
});

test("counted records carry real packed data", () => {
  const f = buildFrame(42, 30);
  const rockRadius = ROCK_LAYOUT.idx.radius;
  for (let i = 0; i < f.rockCount; i++) {
    expect(
      f.rockInstances[i * ROCK_LAYOUT.floats + rockRadius],
    ).toBeGreaterThan(0);
  }
  const shipRadius = SHIP_LAYOUT.idx.radius;
  for (const cls of SHIP_CLASSES) {
    for (const tier of HULL_TIERS) {
      for (let i = 0; i < f.ships.counts[cls][tier]; i++) {
        expect(
          f.ships.instances[cls][tier][i * SHIP_LAYOUT.floats + shipRadius],
        ).toBeGreaterThan(0);
      }
    }
  }
  // Sprite quads: posSize = [cx, cy, hx, hy] — hx must be a real half-size.
  for (let i = 0; i < f.count; i++) {
    expect(f.instances[i * FLOATS_PER_INSTANCE + 2]).toBeGreaterThan(0);
  }
});

test("projection is deterministic: same seed + now → identical frame", () => {
  const a = buildFrame(1234, 60);
  const b = buildFrame(1234, 60);
  expect(b.count).toBe(a.count);
  expect(b.portalCount).toBe(a.portalCount);
  expect(b.rockCount).toBe(a.rockCount);
  expect(b.shieldCount).toBe(a.shieldCount);
  expect(b.baseCount).toBe(a.baseCount);
  expect(b.centerPadCount).toBe(a.centerPadCount);
  expect(b.instances).toEqual(a.instances);
  expect(b.rockInstances).toEqual(a.rockInstances);
  expect(b.shieldInstances).toEqual(a.shieldInstances);
  expect(b.baseInstances).toEqual(a.baseInstances);
  expect(b.centerPadInstances).toEqual(a.centerPadInstances);
  expect(b.ships.counts).toEqual(a.ships.counts);
  expect(b.ships.plumeCount).toBe(a.ships.plumeCount);
  for (const cls of SHIP_CLASSES) {
    for (const tier of HULL_TIERS) {
      expect(b.ships.instances[cls][tier]).toEqual(
        a.ships.instances[cls][tier],
      );
    }
  }
  expect(b.ships.plumes).toEqual(a.ships.plumes);
});

// The graphics tier's particle budget. Shrapnel shares the rock buffer with the
// asteroids, so the trim has to come out of the debris and leave gameplay
// geometry alone. A seeded world carries no debris, so the field is injected.
const frameWithShrapnel = (shrapnel: number, detail?: number) => {
  let w = initWorld(42);
  w = update({ kind: "tick", steps: 30, now: NOW }, w);
  setOrbitPhase(w.age);
  const items = Array.from({ length: shrapnel }, (_, i) => ({
    id: 1000 + i,
    x: 20 + i * 0.5,
    y: 20,
    vx: 0,
    vy: 0,
    spin: 0,
    spinRate: 0,
    life: 30,
    variant: 0,
  }));
  const world = { ...w, projectiles: { items, nextId: 2000 } };
  return createOverlay().build({
    cellPx: fieldViewport(1280, 720, ARENA.w, ARENA.h).scale,
    now: NOW,
    world,
    showHp: true,
    detail,
  });
};

test("the detail budget trims shrapnel but never the asteroids", () => {
  const rocks = buildFrame(42, 30).rockCount; // asteroids alone
  const full = frameWithShrapnel(200).rockCount;
  expect(full).toBe(MAX_ROCKS); // debris fills the buffer at full detail
  // Detail 0 drops every fragment; the asteroids underneath are untouched.
  expect(frameWithShrapnel(200, 0).rockCount).toBe(rocks);
  // And it scales in between, out of the leftover budget only.
  const half = frameWithShrapnel(200, 0.5).rockCount;
  expect(half).toBe(rocks + Math.round((MAX_ROCKS - rocks) / 2));
  // Omitting `detail` is the full frame — existing callers are unaffected.
  expect(frameWithShrapnel(200, 1).rockCount).toBe(full);
});
