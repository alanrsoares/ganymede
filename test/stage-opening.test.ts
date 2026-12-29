// A stranger needs some seconds to find the keys. A stage shows its threat in
// that time, but does not take a life with it. After that a stage needs a pilot.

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
import { update } from "~/world/update";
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

/** A stage 1 where nobody steers, after 155 seconds (including opening cruise). */
const holdFire = (seed: number, hull: Archetype): World => {
  let w = initArcadeWorld(seed, buildRunConfig(hull, "normal", "stage"));
  const keys = { up: false, down: false, left: false, right: false };
  for (let i = 0; i < 155 * GENS_PER_SEC && !runOf(w).over; i++) {
    const offer = runOf(w).offer;
    if (offer) w = update({ kind: "pickAugment", id: offer[0] }, w);
    w = update({ kind: "controlKeys", ...keys, space: true, sx: 0, sy: 0 }, w);
    w = tick(w, 1, i * 16);
  }
  return w;
};

// About one seed in forty lives longer, and CI does not draw the same one as a
// Mac. So two of three must fall.
test.each(
  (["fighter", "scout", "interceptor", "heavy"] as const).flatMap((hull) => [
    [hull, "desktop", DESKTOP] as const,
    [hull, "phone", PHONE] as const,
  ]),
)(
  "holding fire is not enough to pass stage 1: %s on a %s",
  (hull, _, window) => {
    setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H, window);
    const ends = [5, 6, 7].map((seed) => holdFire(seed, hull));
    expect(ends.filter((w) => runOf(w).over).length).toBeGreaterThan(1);
    for (const w of ends) expect(w.boss).toBeNull();
  },
);
