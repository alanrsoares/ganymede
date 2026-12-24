import { expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { SCENERY, sceneOf } from "~/render/scenery";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { initArcadeWorld, initWorld, STAGES } from "~/world";

test("every stage has its own scenery and all-range play has none", () => {
  expect(new Set(STAGES.map((s) => s.scenery)).size).toBe(SCENERY.length);
  STAGES.forEach((stage, i) => {
    const w = initArcadeWorld(
      7 as Seed,
      buildRunConfig("fighter", "normal", "stage", stage),
    );
    expect(sceneOf(w).id).toBe(i + 1);
    expect(sceneOf({ ...w, scrollY: -1e6 }).progress).toBe(1);
  });
  expect(sceneOf(initWorld(1)).id).toBe(0);
});
