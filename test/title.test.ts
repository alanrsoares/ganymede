// The scene behind the title has nobody to restart it, so it must never end.

import { afterEach, expect, test } from "bun:test";
import { flyTitle, isTitle, titleWorld } from "~/runtime/title";
import { DEFAULT_GRID_H, DEFAULT_GRID_W, setGridBounds } from "~/world";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

test("the title's boss and its pilot fight on", () => {
  let world = titleWorld(7);
  const boss = world.boss?.shipId;
  expect(boss).toBeDefined();
  for (let i = 0; i < 4000; i++) world = flyTitle(world);
  expect(world.boss?.shipId).toBe(boss);
  expect(world.boss?.phase).toBe(0);
  expect(world.run).toMatchObject({ over: false, lives: 9 });
  expect(world.controlledShipId).not.toBeNull();
  expect(world.ships.items.length).toBeLessThan(20);
  expect(isTitle(world)).toBe(true);
});
