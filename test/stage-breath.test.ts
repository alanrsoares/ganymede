import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { eyesOf } from "~/render/scenery";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { readObjective } from "~/ui/hudState";
import {
  ARENA,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  SHIELD_KIND,
  STAGE_TWO,
  type StageScript,
  setGridBounds,
  syncField,
  type World,
} from "~/world";
import {
  BREATH_GENS,
  DOOR,
  type Door,
  doorLanding,
  doorOf,
  drawnIn,
  drawsIn,
  iceOf,
  waterOf,
} from "~/world/breath";
import { spawnBullet, spawnMissile } from "~/world/factory";
import { LANDING_HALT_GENS, SCROLL_FIELD_W } from "~/world/scroll";
import { tick } from "~/world/tick";
import { cruiseFor } from "~/world/tuning";

/** The slowest hull, with the rank that the stage starts with. */
const SLOWEST = cruiseFor("heavy", 3);

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const PHONE = { w: 210, h: 400 };
type Window = typeof PHONE | undefined;

/** The trench with nothing in it but its water. */
const EMPTY: StageScript = {
  ...STAGE_TWO,
  entries: [],
  flips: [],
  structures: [],
  choice: undefined,
  cruise: undefined,
};
const start = (stage: StageScript, window?: Window): World => {
  setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H, window);
  const run = buildRunConfig("heavy", "normal", "stage", stage);
  const w = initArcadeWorld(7 as Seed, run);
  syncField(w);
  return w;
};
const pilotOf = (w: World) => {
  const pilot = w.ships.items.find((s) => s.id === w.controlledShipId);
  if (!pilot) throw new Error("no pilot");
  return pilot;
};
const life = (w: World): number => pilotOf(w).hp + pilotOf(w).shield;

type Spot = { x: number; y: number };
type Pilot = (door: Door, at: Spot) => Spot;

/** As deep in the dark lane as the window allows. It moves with the lane. */
const inLane: Pilot = ({ x, y, lane }) => {
  const far = ARENA.h * (0.85 - DOOR.deep);
  return { x: x + Math.sin(lane) * far, y: y + Math.cos(lane) * far };
};

/** Life lost at the Door by a pilot of the slowest hull, who does not shoot. */
const lostBy = (pilot: Pilot, window: Window): number => {
  const door = { at: 20, landing: doorLanding(20), breath: 0, length: 900 };
  let w = start({ ...EMPTY, ...door, boss: undefined }, window);
  let lost = 0;
  for (let gen = 0; gen < 1300; gen++) {
    const door = doorOf(w);
    const at = pilotOf(w);
    const to = door ? pilot(door, at) : at;
    const [dx, dy] = [to.x - at.x, to.y - at.y];
    const push = Math.max(Math.hypot(dx, dy), SLOWEST);
    const items = w.ships.items.map((s) => ({ ...s, invulnTime: 0 }));
    const controlKeys = {
      ...w.controlKeys,
      space: false,
      sx: dx / push,
      sy: dy / push,
    };
    const before = life(w);
    w = tick({ ...w, controlKeys, ships: { ...w.ships, items } }, 1, 0);
    lost += Math.max(0, before - life(w));
  }
  return lost;
};

test.each([undefined, PHONE])(
  "the slowest hull passes the Door unhurt in the dark lane, and nowhere else (%p)",
  (window) => {
    expect(lostBy(inLane, window)).toBe(0);
    expect(lostBy((_, at) => at, window)).toBeGreaterThan(0);
    // Away from the light, but not in the lane.
    const back: Pilot = (_, { x }) => ({ x, y: ARENA.y0 + ARENA.h });
    expect(lostBy(back, window)).toBeGreaterThan(0);
    // In the lane, but too near.
    const near: Pilot = (door, { y }) => ({ x: inLane(door, door).x, y });
    expect(lostBy(near, window)).toBeGreaterThan(0);
  },
);

const breathing = (age: number, scrollY = -800): World => ({
  ...start(EMPTY),
  scrollY,
  age,
});

test("the water draws in, then pushes out, and the ice turns a second before", () => {
  const right = { x: 400, y: 100 };
  const goes = (age: number) =>
    (waterOf(breathing(age), 1)?.(right).x ?? right.x) - right.x;
  expect(goes(BREATH_GENS * 0.25)).toBeLessThan(0);
  expect(goes(BREATH_GENS * 0.75)).toBeGreaterThan(0);
  expect(drawsIn(breathing(BREATH_GENS * 0.25))).toBe(true);
  expect(drawsIn(breathing(BREATH_GENS * 0.75))).toBe(false);
  for (const age of [0, 70, 156, 300])
    expect(iceOf(breathing(age))).toBeCloseTo(drawnIn(breathing(age + 52)), 2);
  // It sleeps at the start of the stage, and in every other one.
  expect(waterOf(breathing(78, -100), 1)).toBeNull();
  expect(waterOf(start({ ...EMPTY, breath: undefined }), 1)).toBeNull();
});

test("it carries the pilot, the shots, the missiles and the drops", () => {
  const w = breathing(BREATH_GENS * 0.25);
  const me = { ...pilotOf(w), x: 400, y: w.scrollY + 150 };
  const only = <T>(item: T) => ({ items: [item], nextId: 2 });
  const at = { id: 1, x: 400, y: w.scrollY + 100, vx: 0, vy: 0 };
  const straight = { angle: 0, targetId: 99 };
  const full: World = {
    ...w,
    ships: only(me),
    bullets: only({ ...spawnBullet(1, me, 400, 0), ...at }),
    missiles: only({ ...spawnMissile(1, me, me), ...at, ...straight }),
    pickups: only({ ...at, kind: SHIELD_KIND, bob: 0 }),
  };
  const next = tick(full, 1, 0);
  const things = [next.ships, next.bullets, next.missiles, next.pickups];
  for (const { items } of things) expect(items[0]?.x).toBeLessThan(399.9);
});

test("the note says what to do before the door opens", () => {
  const { at = 0 } = STAGE_TWO.landing ?? {};
  const note = (landed: number) =>
    readObjective({ ...start(EMPTY), scrollY: -at - 18, landed })?.note;
  expect(note(0)).toBe("The Door: keep out of its light");
  expect(note(LANDING_HALT_GENS)).toBe("The Door: keep out of its light");
  expect(note(LANDING_HALT_GENS + BREATH_GENS * 0.6)).toContain("dark lane");
});

test("a batch of gens carries as far as single ones, and no hull is too slow", () => {
  const at = { x: 460, y: 100 };
  let one = at;
  for (let i = 0; i < 4; i++) {
    const w = breathing(60 + i, -800 - i * 0.4);
    one = waterOf(w, 1)?.(one) ?? one;
  }
  expect(waterOf(breathing(60), 4)?.(at).x).toBeCloseTo(one.x, 6);
  const wall = { x: SCROLL_FIELD_W, y: 0 };
  for (let age = 0; age < BREATH_GENS; age++) {
    const x = waterOf(breathing(age), 1)?.(wall).x ?? wall.x;
    expect(Math.abs(x - wall.x)).toBeLessThan(SLOWEST);
  }
});

test("the last form of the Dreamer whirls on the way in and rings on the way out", () => {
  const last = (STAGE_TWO.boss?.phases.length ?? 0) - 1;
  const w = breathing(0);
  const foe = { ...pilotOf(w), id: 99, colorName: "orange", y: w.scrollY + 60 };
  const fires = (age: number) => {
    const boss = { shipId: 99, name: "", maxHp: 1, phase: last, body: foe };
    const ships = { ...w.ships, items: [...w.ships.items, foe] };
    const next = tick({ ...w, age, ships, boss }, 1, 0);
    return next.ships.items.find((s) => s.id === 99)?.emitter;
  };
  expect(fires(BREATH_GENS * 0.25)).toBe("vortex");
  expect(fires(BREATH_GENS * 0.75)).toBe("ring");
});

test("no eye of the court opens over the trench", () => {
  const landed = (STAGE_TWO.landing?.gens ?? 0) + 1;
  expect(eyesOf({ ...start(EMPTY), landed, scrollY: -2300 })).toBe(0);
});
