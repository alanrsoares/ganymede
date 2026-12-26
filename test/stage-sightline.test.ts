// What a corridor pilot cannot see must not hurt: no shot from behind or from
// under the cockpit, no ship down there, and no shot out of an undrawn portal.

import { afterEach, expect, test } from "bun:test";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  ARENA,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  type FlipState,
  initArcadeWorld,
  type LightCycle,
  PORTALS,
  type StageBossState,
  type StageScript,
  setGridBounds,
  syncField,
  type World,
} from "~/world";
import { placeShip, spawnBullet } from "~/world/factory";
import { tick } from "~/world/tick";
import { COCKPIT_SHARE, shipRadius } from "~/world/tuning";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const FIGHT: FlipState = {
  phase: "fight",
  gens: 0,
  maxGens: 9999,
  banner: "",
  spawns: [],
  ids: [2],
};
const EMPTY: StageScript = { name: "empty", entries: [] };

const ORANGE = { name: "orange", rgb: [1, 0.5, 0] } as const;
const enemyAt = (x: number, y: number, fireCooldown: number): LightCycle => ({
  ...placeShip(2, x, y, 2, "fighter", ORANGE),
  fireCooldown,
});

const corridor = (): World =>
  initArcadeWorld(7, buildRunConfig("fighter", "normal", "stage", EMPTY));
/** The brawl lasts for as long as one enemy of it does. */
const brawl = (): World => {
  const w = corridor();
  const items = [...w.ships.items, enemyAt(20, 20, 999)];
  return { ...w, flip: FIGHT, ships: { items, nextId: 3 } };
};
const arena = (): World => ({
  ...initArcadeWorld(7, buildRunConfig("fighter", "normal")),
  asteroids: { items: [], nextId: 1 },
});

const pilotOf = (w: World): LightCycle => {
  const s = w.ships.items.find((x) => x.id === w.controlledShipId);
  if (!s) throw new Error("no pilot");
  return s;
};

/** One loaded gunner at `gunY`, in range of a pilot at `pilotY`: does it fire? */
const fires = (w: World, pilotY: number, gunY: number): boolean => {
  syncField(w);
  const pilot = { ...pilotOf(w), x: 200, y: ARENA.y0 + pilotY };
  const gun = enemyAt(230, ARENA.y0 + gunY, 0);
  const next = tick({ ...w, ships: { items: [pilot, gun], nextId: 3 } }, 1, 16);
  return next.bullets.items.some((b) => b.owner === 2);
};

test("an enemy behind a corridor pilot holds its fire", () => {
  expect(fires(corridor(), 180, 120)).toBe(true);
  expect(fires(corridor(), 180, 200)).toBe(false);
  // Under the cockpit, though the pilot is high enough to have it in range.
  expect(fires(corridor(), 180, DEFAULT_GRID_H - 10)).toBe(false);
  expect(fires(brawl(), 180, 200)).toBe(true);
  expect(fires(arena(), 180, 200)).toBe(true);
});

test("a pilot who climbs past the middle is no safer there", () => {
  expect(fires(corridor(), 20, 80)).toBe(true);
  expect(fires(corridor(), 20, DEFAULT_GRID_H - 10)).toBe(false);
});

/** The pilot after `gens` on a stick held down, from the bottom edge. */
const pressDown = (w: World, gens: number): World => {
  syncField(w);
  const low = ARENA.y0 + ARENA.h - 1;
  let now: World = {
    ...w,
    controlModel: "direct",
    controlKeys: { ...w.controlKeys, down: true },
    ships: {
      ...w.ships,
      items: w.ships.items.map((s) =>
        s.id === w.controlledShipId ? { ...s, x: 60, y: low } : s,
      ),
    },
  };
  for (let i = 0; i < gens; i++) now = tick(now, 1, i * 16);
  return now;
};

test("the corridor ends for the pilot above the cockpit, and at a boss too", () => {
  const line = (w: World) =>
    w.scrollY + DEFAULT_GRID_H * (1 - COCKPIT_SHARE) - shipRadius(2);
  const flown = pressDown(corridor(), 20);
  expect(pilotOf(flown).y).toBeCloseTo(line(flown));
  const boss = { shipId: 9, body: {} } as unknown as StageBossState;
  const fought = pressDown({ ...corridor(), boss }, 20);
  expect(pilotOf(fought).y).toBeCloseTo(line(fought));
});

test("a field that wraps has no floor", () => {
  for (const w of [brawl(), arena()]) {
    const { y } = pilotOf(pressDown(w, 6));
    expect(y - w.scrollY).toBeLessThan(20); // out at the bottom, in at the top
  }
});

test("only a portal that is drawn throws a shot across the field", () => {
  const jumps = (w: World): boolean => {
    syncField(w);
    const { x, y } = PORTALS[0];
    const bolt = { ...spawnBullet(1, pilotOf(w), x, y), x, y };
    const next = tick({ ...w, bullets: { items: [bolt], nextId: 2 } }, 1, 16);
    const b = next.bullets.items.find((it) => it.id === 1);
    return Math.hypot((b?.x ?? x) - x, (b?.y ?? y) - y) > 40;
  };
  expect(jumps(corridor())).toBe(false);
  expect(jumps(brawl())).toBe(true);
  expect(jumps(arena())).toBe(true);
});
