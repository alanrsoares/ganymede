// The scene behind the title: the first boss, and a pilot who can not die. No
// one plays it, so nothing here may reach the sound, the HUD or a saved run.

import type { Seed } from "~/engine/rng";
import { spare, weave } from "~/gallery/autopilot";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { initArcadeWorld, STAGE_ONE, type World } from "~/world";

const { scenery, boss } = STAGE_ONE;
export const TITLE_CONFIG = buildRunConfig("fighter", "normal", "stage", {
  name: "",
  scenery,
  length: 1,
  entries: [],
  boss,
});

const NO_BURSTS: World["bursts"] = { items: [], nextId: 1 };
const SETTLE_GENS = 420; // the boss is down at its hold

/** Below its first hull point the boss has no shield, whose flash would drown
 * the type. */
const HULL = 0.99;

/** One tick of the scene. */
export const flyTitle = (world: World, now?: number): World =>
  weave(spare(world, HULL), now);

export const titleWorld = (seed: number): World => {
  let world = initArcadeWorld(seed as Seed, TITLE_CONFIG);
  for (let i = 0; i < SETTLE_GENS; i++) world = flyTitle(world);
  // Their blasts are timed by a clock that is not the page's.
  return { ...world, bursts: NO_BURSTS };
};

/** The scene for the HUD, the sound and the rewards: nobody flies in it. */
export const hushed = (world: World): World => ({
  ...world,
  run: null,
  boss: null,
  controlledShipId: null,
  bursts: NO_BURSTS,
});

/** On a narrow screen the view follows the ship under control. */
export const watchBoss = (world: World): World => ({
  ...world,
  controlledShipId: world.boss?.shipId ?? null,
});

export const isTitle = (world: World): boolean => world.config === TITLE_CONFIG;
