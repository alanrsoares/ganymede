// Chapter 0 of the story (docs/stages.md): the first ship that reached the ice,
// and the door it broke. It comes once, before the first run into stage 1.
//
// It is no stage of the roster, and it lives outside src/world, since a change
// there would make every saved run unreadable.

import { type Kv, kv } from "~/drydock/env";
import { clamp01 } from "~/engine/physics";
import {
  ARENA,
  type MatchConfig,
  STAGE_ONE,
  type StageScript,
  type World,
} from "~/world";
import { SCROLL_FIELD_W } from "~/world/scroll";

export const STAGE_ZERO: StageScript = {
  name: "First light",
  scenery: "trench", // for its ice. The backdrop has a place of its own
  quiet: [0, Number.POSITIVE_INFINITY],
  entries: [],
  // Two ways, then one, and then a wall that only a shot opens. An upright phone
  // shows cells 140 to 340, so each way is in there.
  belts: [
    { at: 70, ways: [150, 330], size: 13, rows: 1 },
    { at: 230, ways: [172], size: 13, rows: 1 },
    { at: 390, ways: [], size: 12, rows: 1 },
  ],
  // The window stops at the door, and only the door ends the stage.
  landing: { at: 690, gens: Number.POSITIVE_INFINITY, orders: [] },
};

export const isZero = ({ config }: Pick<World, "config">): boolean =>
  config.run?.stage === STAGE_ZERO;

/** Gens on the landing when the door begins to show, and when it is there. Its
 * line is over by then. */
export const DOOR_SHOWS = 500;
const DOOR_STANDS = 600;

/** Where the door stands: of the window down, and in cells from its middle. */
export const ZERO_DOOR = { deep: 0.25, reach: 26 } as const;

/** How far the door has come out of the light, 0..1. */
export const doorComes = ({ landed = 0 }: World): number =>
  clamp01((landed - DOOR_SHOWS) / (DOOR_STANDS - DOOR_SHOWS));

/** Does the pilot, or a shot, touch the door? */
export const touchesDoor = (world: World): boolean => {
  if (doorComes(world) < 1) return false;
  const { ships, bullets, missiles, scrollY } = world;
  const [x, y] = [SCROLL_FIELD_W / 2, scrollY + ZERO_DOOR.deep * ARENA.h];
  return [...ships.items, ...bullets.items, ...missiles.items].some(
    (one) => Math.hypot(one.x - x, one.y - y) < ZERO_DOOR.reach,
  );
};

/** Nobody can lose here: a life comes back at once. */
export const unharmed = (world: World): World =>
  world.run && world.run.lives < 3
    ? { ...world, run: { ...world.run, lives: 3 } }
    : world;

const KEY = "ganymede.chapter-zero.v1";

export const zeroIsSeen = (storage: Kv = kv): boolean =>
  storage.getItem(KEY) === "seen";

/** Does chapter 0 come before this run? */
export const zeroIsDue = (
  { run }: Pick<MatchConfig, "run">,
  storage: Kv = kv,
): boolean =>
  run?.stage === STAGE_ONE && !run.skipCruise && !zeroIsSeen(storage);

/** A full or closed storage shows it again, and that is all. */
export const keepZero = (storage: Kv = kv): void => {
  try {
    storage.setItem(KEY, "seen");
  } catch {}
};
