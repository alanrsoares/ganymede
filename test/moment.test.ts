import { afterEach, expect, test } from "bun:test";
import { DEFAULT_GRID_H, DEFAULT_GRID_W, setGridBounds } from "~/world";
import { flyTo, isMoment } from "../scripts/lib/moment";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const WIDE = { w: 480, h: 270 };

test("a moment is a stage and a place in it; the rest are exhibits", () => {
  for (const name of [
    "1:600",
    "2:halt",
    "3:fight",
    "4:boss",
    "4:boss@0.2",
    "4:clear",
  ])
    expect(isMoment(name)).toBe(true);
  for (const name of ["elder", "elder/0.5/700", "5:boss", "1:"])
    expect(isMoment(name)).toBe(false);
});

test("it flies to the arena, and to a boss at its share of hit points", () => {
  expect(flyTo("1:fight", WIDE).world.flip?.phase).toBe("fight");
  const { boss, ships } = flyTo("1:boss@0.2", WIDE).world;
  const hp = ships.items.find((s) => s.id === boss?.shipId)?.hp ?? 0;
  expect(boss?.phase).toBeGreaterThan(0);
  expect(hp / (boss?.maxHp ?? 0)).toBeLessThanOrEqual(0.2);
});

test("it flies to the last breath of a boss, before the stage is clear", () => {
  const { boss, winner } = flyTo("1:clear", WIDE).world;
  expect(boss?.dying).toBeDefined();
  expect(winner).toBeNull();
});
