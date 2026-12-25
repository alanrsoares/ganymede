import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  ARENA,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  STAGE_ONE,
  type StagePathKind,
  setGridBounds,
  syncField,
  type World,
} from "~/world";
import { tick } from "~/world/tick";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

// Fly one boss behaviour alone, with the pilot pinned at `pilotX`.
const fly = (path: StagePathKind, pilotX: number, gens = 700) => {
  const boss = STAGE_ONE.boss;
  if (!boss) throw new Error("no boss");
  const stage = {
    name: "motion",
    length: 8,
    entries: [],
    boss: {
      ...boss,
      phases: [{ emitter: "spread" as const, hpFraction: 1, path }],
    },
  };
  let w: World = initArcadeWorld(
    7 as Seed,
    buildRunConfig("fighter", "normal", "stage", stage),
  );
  syncField(w);
  const track: { x: number; y: number; angle: number; dv: number }[] = [];
  let v = [0, 0];
  for (let i = 0; i < gens; i++) {
    const items = w.ships.items.map((s) =>
      s.id === w.controlledShipId
        ? { ...s, x: pilotX, y: w.scrollY + 235, hp: s.maxHp }
        : s,
    );
    w = tick({ ...w, ships: { ...w.ships, items } }, 1, i * 16);
    const b = w.ships.items.find((s) => s.id === w.boss?.shipId);
    if (!b) continue;
    const dv = Math.hypot(b.vx - v[0], b.vy - v[1]);
    v = [b.vx, b.vy];
    if (i > 150) track.push({ x: b.x, y: b.y - w.scrollY, angle: b.angle, dv });
  }
  return track;
};
const span = (a: number[]) => Math.max(...a) - Math.min(...a);

test.each(["prowl", "orbit"] as const)("%s roams both axes smoothly", (p) => {
  const t = fly(p, 240);
  expect(span(t.map((q) => q.x))).toBeGreaterThan(150);
  expect(span(t.map((q) => q.y))).toBeGreaterThan(20);
  expect(Math.max(...t.map((q) => q.dv))).toBeLessThan(1);
});

test("stalk closes on the pilot's column, on either side", () => {
  expect(fly("stalk", 100).at(-1)?.x).toBeCloseTo(100, -1);
  expect(fly("stalk", 380).at(-1)?.x).toBeCloseTo(380, -1);
});

test("lunge plunges and returns, and never leaves the field", () => {
  const t = fly("lunge", 120);
  const ys = t.map((q) => q.y);
  expect(Math.max(...ys)).toBeGreaterThan(110);
  expect(Math.min(...ys)).toBeLessThan(70);
  expect(Math.max(...ys)).toBeLessThan(ARENA.h - 40);
});

test("the boss turns its face toward the pilot", () => {
  const facing = (pilotX: number): number => {
    const t = fly("prowl", pilotX);
    return t.reduce((sum, q) => sum + q.angle, 0) / t.length;
  };
  expect(Math.abs(facing(60) - facing(420))).toBeGreaterThan(0.4);
});
