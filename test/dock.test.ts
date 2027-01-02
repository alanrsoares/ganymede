import { beforeEach, expect, test } from "bun:test";
import { readCues } from "~/runtime/rewards";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { initArcadeWorld, type LightCycle, update, type World } from "~/world";
import { dockSpot, feedsOf, LAUNCH_GENS } from "~/world/dock";
import { within } from "~/world/math";
import { CENTER_PAD_RADIUS, shipRadius } from "~/world/tuning";
import {
  ARENA,
  type DockId,
  setOrbitPhase,
  type World as W,
} from "~/world/types";

const arena = (): World =>
  initArcadeWorld(7, buildRunConfig("fighter", "easy"));

const pilot = (w: World): LightCycle => {
  const s = w.ships.items.find((p) => p.id === w.controlledShipId);
  if (!s) throw new Error("nobody flies");
  return s;
};

const withPilot = (w: World, patch: Partial<LightCycle>): World => ({
  ...w,
  // Alone, or the first wave would decide the test.
  ships: { ...w.ships, items: [{ ...pilot(w), ...patch }] },
  asteroids: { ...w.asteroids, items: [] },
  pickups: { ...w.pickups, items: [] },
});

const over = (at: DockId, dx = 6, patch: Partial<LightCycle> = {}): World => {
  const w = arena();
  setOrbitPhase(w.age);
  const spot = dockSpot(at, pilot(w));
  if (!spot) throw new Error(`no ${at}`);
  return withPilot(w, { x: spot.x + dx, y: spot.y, ...patch });
};

const push = (w: World, keys: Partial<W["controlKeys"]>): World => ({
  ...w,
  controlKeys: { ...w.controlKeys, ...keys },
});

const fly = (w: World, gens: number): World => {
  let next = w;
  for (let i = 0; i < gens; i++)
    next = update({ kind: "tick", steps: 1, now: (w.age + i) * 16 }, next);
  return next;
};

const offBy = (w: World, at: DockId): number => {
  setOrbitPhase(w.age);
  const spot = dockSpot(at, pilot(w));
  return spot ? Math.hypot(pilot(w).x - spot.x, pilot(w).y - spot.y) : NaN;
};

beforeEach(() => setOrbitPhase(0));

for (const model of ["direct", "inertial"] as const) {
  test(`a ship at rest is taken and carried along (${model})`, () => {
    const start = { ...over("heal0"), controlModel: model };
    const held = fly(start, 120);
    expect(pilot(held).dock).toEqual({ at: "heal0", hold: 1 });
    expect(offBy(held, "heal0")).toBeLessThan(2);
    // The ring has turned, so a ship that only stood still would be left behind.
    expect(
      within(pilot(held).x, pilot(held).y, pilot(start).x, pilot(start).y, 10),
    ).toBe(false);
  });
}

test("a ship at cruise is caught, but a short release costs little speed", () => {
  const cruising = fly(push(over("heal0", -11), { right: true }), 4);
  const speed = (w: World) => Math.hypot(pilot(w).vx, pilot(w).vy);
  const coasting = push(cruising, { right: false });
  expect(speed(fly(coasting, 4))).toBeGreaterThan(speed(cruising) * 0.85);
  expect(pilot(fly(coasting, 60)).dock).toEqual({ at: "heal0", hold: 1 });
});

test("any push lets go at once, and throws the ship clear", () => {
  const held = fly(over("home"), 60);
  const away = fly(push(held, { right: true }), 1);
  expect(pilot(away).boostTime).toBe(LAUNCH_GENS);
  expect(pilot(away).dock?.hold).toBeLessThan(1);
  const gone = fly(away, 12);
  expect(pilot(gone).dock).toBeUndefined();
  expect(pilot(gone).x).toBeGreaterThan(pilot(held).x + 10);
});

test("a ship that only flies over is not touched", () => {
  const w = fly(push(over("heal0", -12), { right: true }), 3);
  expect(pilot(w).dock).toBeUndefined();
  expect(pilot(w).boostTime).toBe(0);
});

test("the berth at the center pad keeps the hull off the star", () => {
  const start = over("center", CENTER_PAD_RADIUS + shipRadius(1) + 6);
  const held = fly(start, 60);
  expect(pilot(held).dock?.hold).toBe(1);
  expect(pilot(held).hp).toBe(pilot(start).hp);
  expect(offBy(held, "center")).toBeGreaterThan(
    CENTER_PAD_RADIUS + shipRadius(pilot(held).level),
  );
});

test("a dead engine is held only where there is fuel", () => {
  expect(pilot(fly(over("heal0", 2, { fuel: 0 }), 20)).dock).toBeUndefined();
  const home = pilot(fly(over("home", 2, { fuel: 0 }), 40));
  expect(home.dock?.at).toBe("home");
  expect(home.fuel).toBeGreaterThan(0);
});

test("a stage has no docks", () => {
  const w = initArcadeWorld(7, buildRunConfig("fighter", "easy", "stage"));
  const at = { x: ARENA.x0 + ARENA.w / 2, y: ARENA.y0 + ARENA.h / 2 };
  const there = fly(withPilot(w, at), 30);
  expect(pilot(there).dock).toBeUndefined();
});

test("the pilot hears the hold close once, and the end of the gift once", () => {
  let w = over("heal0", 2);
  w = withPilot(w, { x: pilot(w).x, y: pilot(w).y, hp: pilot(w).maxHp - 4 });
  const heard: string[] = [];
  for (let i = 0; i < 80; i++) {
    const next = fly(w, 1);
    heard.push(...readCues(w, next, 0).map((c) => c.kind));
    w = next;
  }
  expect(feedsOf(w, pilot(w))).toEqual([]);
  expect(heard.filter((k) => k === "docked" || k === "fed")).toEqual([
    "docked",
    "fed",
  ]);
});
