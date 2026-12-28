import { expect, test } from "bun:test";
import { FLEES, withFleeing } from "~/render/fleeing";
import {
  endWait,
  initLoopState,
  type LoopState,
  stepShut,
} from "~/runtime/frame";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { initArcadeWorld, STAGE_FOUR, STAGE_ONE, type World } from "~/world";

const at = (cell: number, over: Partial<World> = {}): World => ({
  ...initArcadeWorld(
    5,
    buildRunConfig("fighter", "normal", "stage", STAGE_FOUR),
  ),
  scrollY: -cell,
  landed: STAGE_FOUR.landing?.gens,
  ...over,
});
const added = (world: World) =>
  withFleeing(world, 0.5).ships.items.slice(world.ships.items.length);

test("one night-gaunt flies down past the pilot, and only in the picture", () => {
  const [from, to] = FLEES;
  const world = at(from + 1);
  const before = world.ships.items.length;
  const [first] = added(world);
  const [last] = added(at(to - 1));
  expect(first.skin).toBe("nightgaunt");
  // In at the top of the window and out at the bottom.
  expect(first.y - world.scrollY).toBeLessThan(0);
  expect(last.y + to - 1).toBeGreaterThan(200);
  expect(world.ships.items).toHaveLength(before);
});

test("it flees at no other time, and on no other stage", () => {
  const mid = (FLEES[0] + FLEES[1]) / 2;
  const one = initArcadeWorld(
    5,
    buildRunConfig("fighter", "normal", "stage", STAGE_ONE),
  );
  const boss = { shipId: 9 } as World["boss"];
  expect(added(at(mid))).toHaveLength(1);
  for (const world of [
    at(FLEES[0]),
    at(FLEES[1]),
    at(mid, { landed: 10 }),
    at(mid, { boss }),
    { ...one, scrollY: -mid },
  ])
    expect(added(world)).toEqual([]);
});

test("the gate shuts once, sounds as its horns meet, and opens for a new run", () => {
  const state: LoopState = initLoopState();
  const steps = () =>
    Array.from({ length: 200 }, () => stepShut(state, 0.05)).filter(Boolean);
  expect(steps()).toEqual([]);
  expect(state.shut).toBeNull();
  state.shut = 0;
  expect(steps()).toEqual([true]);
  expect(state.shut).toBe(1);
  endWait(state);
  expect(state.shut).toBeNull();
});
