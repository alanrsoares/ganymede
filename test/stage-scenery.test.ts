import { expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { VOID } from "~/gallery/exhibits";
import { SCENERY, sceneOf } from "~/render/scenery";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { initArcadeWorld, initWorld, STAGES } from "~/world";

test("every stage has its own scenery and all-range play hangs over the moon", () => {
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
  // The gallery shows its exhibits before an empty sky, not before the moon.
  expect(sceneOf(VOID).id).toBe(SCENERY.length + 1);
});
