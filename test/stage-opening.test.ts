// A stranger needs some seconds to find the keys. A stage shows its threat in
// that time, but does not take a life with it.

import { afterEach, expect, test } from "bun:test";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  type Archetype,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  SCROLL_FIELD_W,
  STAGES,
  type StageWindow,
  setGridBounds,
  type World,
} from "~/world";
import { tick } from "~/world/tick";
import { runOf } from "./arcade-helpers";

const GENS_PER_SEC = 52;
const DESKTOP = { w: SCROLL_FIELD_W, h: DEFAULT_GRID_H };
const PHONE = { w: 210, h: 400 };

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

/** Seconds until nobody at the keys costs a life, up to `limit`. */
const firstLife = (
  stage: number,
  hull: Archetype,
  window: StageWindow,
  limit: number,
): number => {
  setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H, window);
  const config = buildRunConfig(hull, "normal", "stage", STAGES[stage - 1]);
  let w: World = initArcadeWorld(5, config);
  const { lives } = runOf(w);
  for (let i = 0; i < limit * GENS_PER_SEC; i++) {
    w = tick(w, 1, i * 16);
    if (runOf(w).lives < lives) return i / GENS_PER_SEC;
  }
  return limit;
};

test.each([
  ["desktop", DESKTOP],
  ["phone", PHONE],
] as const)("a %s pilot has time to find the keys", (_, window) => {
  expect(firstLife(1, "fighter", window, 12)).toBe(12);
  for (const hull of ["fighter", "scout", "interceptor", "heavy"] as const)
    expect(firstLife(3, hull, window, 6)).toBe(6);
});
