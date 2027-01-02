import { afterEach, expect, test } from "bun:test";
import { DEFAULT_GRID_H, DEFAULT_GRID_W, setGridBounds } from "~/world";
import { flyTo, having, isMoment } from "../scripts/lib/moment";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const WIDE = { w: 480, h: 270 };

test("a moment is a stage and a place in it; the rest are exhibits", () => {
  for (const name of [
    "1:600",
    "1:600c",
    "2:halt",
    "3:fight",
    "4:boss",
    "4:boss@0.2",
    "4:clear",
    "3:look+40",
    "2:-900c",
    "3:look@0.35",
    "scout-1/1:600",
    "reef-5/3:boss@0.2",
  ])
    expect(isMoment(name)).toBe(true);
  for (const name of [
    "elder",
    "elder/0.5/700",
    "5:boss",
    "1:",
    "elder-5/1:600",
  ])
    expect(isMoment(name)).toBe(false);
});

test("it flies to the arena, and to a boss at its share of hit points", () => {
  expect(flyTo("1:fight", WIDE).world.flip?.phase).toBe("fight");
  const { boss, ships } = flyTo("1:boss@0.2", WIDE).world;
  const hp = ships.items.find((s) => s.id === boss?.shipId)?.hp ?? 0;
  expect(boss?.phase).toBeGreaterThan(0);
  expect(hp / (boss?.maxHp ?? 0)).toBeLessThanOrEqual(0.2);
});

test("it flies to a mark of the stage in cells", () => {
  const { scrollY } = flyTo("2:300c", WIDE).world;
  expect(-scrollY).toBeGreaterThanOrEqual(300);
  expect(-scrollY).toBeLessThan(302);
});

test("it flies with the hull, the gun and the path that the name asks for", () => {
  const { world, launched } = flyTo("needle-4/3:60", WIDE);
  expect(launched.run?.playerArchetype).toBe("interceptor");
  expect(world.run?.path).toBe("needle");
  expect(world.run?.weapon).toBe(4);
  // A hull with no path yet is a moment too.
  expect(flyTo("scout-2/1:60", WIDE).world.run?.path).toBeUndefined();
});

test("it knows the memos up to there, and who fell before", () => {
  const { world } = flyTo("2:300c", WIDE);
  const memory = having(["bones", "wreck"], world);
  expect(memory).toMatchObject({ marks: { bones: null }, follows: true });
  expect(memory.wreck?.memo).toBe("trench-memo-4");
  expect(memory.memos).toEqual([
    "approach-memo-1",
    "approach-memo-1b",
    "approach-memo-1c",
    "approach-memo-1d",
    "approach-memo-1e",
    "approach-memo-1f",
    "approach-memo-2",
    "approach-memo-3",
    "trench-memo-4",
    "trench-memo-4b",
    "trench-memo-4c",
    "trench-memo-4d",
    "trench-memo-4e",
    "trench-memo-4f",
  ]);
  expect(having([], world).wreck).toBeNull();
  expect(() => having(["wrek"])).toThrow("no such mark: wrek");
});

test("it stops where a hull must choose its path", () => {
  const { offer } = flyTo("heavy-4/3:choice", WIDE).world.run ?? {};
  expect(offer).toEqual(["furnace", "reef"]);
});

test("it flies to the last breath of a boss, before the stage is clear", () => {
  const { boss, winner } = flyTo("1:clear", WIDE).world;
  expect(boss?.dying).toBeDefined();
  expect(winner).toBeNull();
});

test("ticks after a moment run on when the moment is over", () => {
  const { world } = flyTo("2:halt+120", WIDE);
  expect(world.flip?.phase).not.toBe("halt");
});

test("a picture can ask for marks, and only for those that exist", () => {
  expect(having([]).marks).toEqual({});
  expect(having(["bones", "obeyed"]).marks).toEqual({
    bones: null,
    obeyed: null,
  });
  expect(() => having(["bone"])).toThrow("no such mark: bone");
});
