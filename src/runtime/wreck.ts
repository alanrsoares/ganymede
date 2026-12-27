// The ship of the last pilot who fell. It drifts by once, in the first stage of
// the next run, and says one memo to a pilot who flies close. It lives outside
// the sim: where it is comes from the scroll alone, and the overlay draws it.

import { clipOf, type LineId, UP_GENS } from "~/ui/lines";
import {
  ARENA,
  type Archetype,
  type LightCycle,
  STAGES,
  type World,
} from "~/world";
import { rollShip } from "~/world/factory";

export interface Wreck {
  readonly hull: Archetype;
  readonly level: number;
  /** What it says. Null when its pilot recorded nothing. */
  readonly memo: LineId | null;
  /** The age of the stage at which it began to speak. It does so once. */
  readonly at: number | null;
}

/** The cell of each stage at which it comes on. Nobody speaks for most of the
 * time that it is on the screen, and few enemies come. */
const COMES = [300, 380, 130, 100];
/** Clear of the gates, and on a phone still in sight of who flies in the middle. */
const SIDE = 325;
/** How far it drifts to the middle and turns, for each cell of the stage. */
const DRIFT = 0.08;
const TURN = 0.006;
const HEADING = 0.7;
/** Cells over each edge at which nothing of it shows. */
const EDGE = 20;
const CLOSE = 60;
/** ship.wgsl draws a hull with a tint below 0 with its light out. */
const DARK = [-0.01, -0.01, -0.01] as const;

/** Cells of the stage since it came on, below 0 before that. */
const gone = ({ config, scrollY }: World): number => {
  const name = config.run?.stage?.name;
  const comes = COMES[STAGES.findIndex((s) => s.name === name)];
  return comes === undefined ? Number.NEGATIVE_INFINITY : -scrollY - comes;
};

const placeOf = (world: World) => {
  const by = gone(world);
  return {
    x: ARENA.x0 + SIDE - DRIFT * by,
    y: world.scrollY + by,
    angle: HEADING + TURN * by,
  };
};

const isSeen = (world: World): boolean => {
  const by = gone(world);
  return by > -EDGE && by < ARENA.h + EDGE;
};

/** The bare hull of its class, with no light in it. Null when it is not on the
 * screen. */
export const wreckBody = (
  world: World,
  wreck: Wreck | null,
): LightCycle | null => {
  if (!wreck || !isSeen(world)) return null;
  const [ship] = rollShip(0, -1, 0, 0, wreck.level, undefined, wreck.hull);
  // With no fuel it bobs, as every ship does that drifts.
  return { ...ship, ...placeOf(world), color: DARK, fuel: 0 };
};

/** The wreck after a tick. It speaks to a pilot who is close, once nobody else
 * has a word to say, and nothing is left of it when it has gone by. */
export const wreckAfter = (
  wreck: Wreck | null,
  world: World,
  pilot: LightCycle | undefined,
  quiet: () => boolean,
): Wreck | null => {
  if (!wreck) return null;
  const { memo, at } = wreck;
  if (at === null && memo && pilot && isSeen(world)) {
    const { x, y } = placeOf(world);
    const close = Math.hypot(pilot.x - x, pilot.y - y) < CLOSE;
    return close && quiet() ? { ...wreck, at: world.age } : wreck;
  }
  const speaks = at !== null && world.age - at < UP_GENS;
  return speaks || gone(world) < ARENA.h + EDGE ? wreck : null;
};

/** The clip to play as it begins to speak. */
export const wreckClip = (
  before: Wreck | null,
  after: Wreck | null,
): string | null =>
  after?.memo && after.at !== null && before?.at === null
    ? clipOf(after.memo, after.hull)
    : null;
