import { expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { VOID } from "~/gallery/exhibits";
import { eyesOf, maskOf, SCENERY, sceneOf } from "~/render/scenery";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { initArcadeWorld, initWorld, STAGES, type World } from "~/world";
import { MOULT_GENS } from "~/world/tuning";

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

test("the court slides from one mask of its boss to the next, with no jump", () => {
  const wears = (body: { y: number; form?: number; moult?: number }): number =>
    maskOf({ ...initWorld(1), boss: { body } } as World);
  expect(maskOf(initWorld(1))).toBe(0);
  expect(wears({ y: -40 })).toBe(0);
  expect(wears({ y: 98 })).toBe(1);
  expect(wears({ y: 98, form: 1, moult: 0 })).toBe(1);
  expect(wears({ y: 98, form: 1, moult: MOULT_GENS / 2 })).toBe(1.5);
  expect(wears({ y: 98, form: 1 })).toBe(2);
  expect(wears({ y: 98, form: 2, moult: MOULT_GENS })).toBe(3);
});

test("only the death of the last lock opens the eye in the wall", () => {
  const w = {
    ...initWorld(1),
    config: { run: { playerTeam: "cyan", stage: STAGES[2] } },
  } as unknown as World;
  const dying = (gens: number) =>
    eyesOf({ ...w, boss: { dying: gens } } as World);
  expect(eyesOf({ ...w, scrollY: -2000 })).toBe(0);
  expect(dying(60)).toBeGreaterThan(0);
  expect(dying(200)).toBe(1);
  expect(eyesOf({ ...w, winner: "cyan" })).toBe(1);
  expect(eyesOf({ ...w, winner: "crimson" })).toBe(0);
});
