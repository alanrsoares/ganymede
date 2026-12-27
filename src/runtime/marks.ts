// What a run remembers of its pilot. A mark is earned by flying, never from a
// menu, and it changes words only (src/ui/lines.ts). It lives outside the sim,
// so no saved or recorded run depends on it.

import { type LineId, lineFor } from "~/ui/lines";
import { ARENA, type LightCycle, type World } from "~/world";
import { bonesOn, stops } from "~/world/bones";
import { riteShare } from "~/world/calls";

/** Each mark in the order of the story, and what the results say of it. */
export const MARKS = {
  bones: "You waited behind the bones.",
  mercy: "You left the lost patrol alive.",
  listened: "You stayed near the song.",
  obeyed: "You stood where CONTROL said.",
} as const;
export type Mark = keyof typeof MARKS;
const ALL = Object.keys(MARKS) as Mark[];

/** The marks that a run has, each with the line that was up when it came. That
 * line keeps its words: the mark counts from the next one on. */
export type Marks = Readonly<Partial<Record<Mark, LineId | null>>>;

export interface Memory {
  readonly marks: Marks;
  /** Where on the screen the pilot stopped behind a bone, and for how long. */
  readonly stop: { x: number; y: number; gens: number } | null;
  /** Gens near the singer that sings now. */
  readonly song: number;
  /** Orders of CONTROL that the pilot obeyed. */
  readonly orders: number;
}

export const NO_MEMORY: Memory = { marks: {}, stop: null, song: 0, orders: 0 };

/** Two seconds behind a bone. */
const STOP_GENS = 104;
/** Cells that a pilot who stands still may drift. */
const STILL = 8;
/** Cells over the ship in which a bone is cover, and the step that finds it. */
const COVER = 90;
const STEP = 8;

/** Half of a song: the other half is left to end it. */
const SONG_GENS = 208;
/** Nearer than the place where each life begins. */
const NEAR = 96;

/** The fourth order is the lie. */
const TRUE_ORDERS = 3;

type Pilot = LightCycle | undefined;

/** Would a bone stop a shot that falls straight at the ship? One that is still
 * over the top of the screen is no cover. */
const isBehind = (world: World, { x, y }: LightCycle): boolean =>
  bonesOn(world).some((bone) => {
    const top = Math.max(y - COVER, world.scrollY);
    for (let at = y - STEP; at >= top; at -= STEP)
      if (stops(bone, { x, y: at, vx: 0, vy: STEP }, 1)) return true;
    return false;
  });

const stopOf = (
  stop: Memory["stop"],
  world: World,
  pilot: Pilot,
  steps: number,
): Memory["stop"] => {
  if (!pilot || !isBehind(world, pilot)) return null;
  const [x, y] = [pilot.x, pilot.y - world.scrollY];
  const stays = stop && Math.hypot(x - stop.x, y - stop.y) < STILL;
  return stays ? { ...stop, gens: stop.gens + steps } : { x, y, gens: 0 };
};

const songOf = (
  song: number,
  { ships }: World,
  pilot: Pilot,
  steps: number,
): number => {
  const singer = ships.items.find((s) => s.calls);
  if (!singer) return 0;
  const near =
    pilot && Math.hypot(pilot.x - singer.x, pilot.y - singer.y) < NEAR;
  return near && riteShare(singer) > 0 ? song + steps : song;
};

/** The columns of an order fire at the side that CONTROL did not name. */
const obeyedIn = (before: World, world: World, pilot: Pilot): number => {
  const orders = world.config.run?.stage?.landing?.orders ?? [];
  const side = pilot && pilot.x < ARENA.x0 + ARENA.w / 2 ? "left" : "right";
  return orders.slice(0, TRUE_ORDERS).filter((order) => {
    const fires = order.at + order.fill;
    const now = (before.landed ?? 0) < fires && (world.landed ?? 0) >= fires;
    return now && pilot && side !== order.side;
  }).length;
};

/** Is every ship of the patrol dark? That ends the fight, and no shot can
 * finish one after it. */
const isMercy = ({ adrift }: World): boolean =>
  !!adrift && adrift.hulls.length === adrift.ids.length;

/** What the run remembers after a tick. */
export const remember = (
  memory: Memory,
  before: World,
  world: World,
): Memory => {
  const steps = world.age - before.age;
  if (steps <= 0 || !world.config.run?.stage || world.run?.over) return memory;
  const pilot = world.ships.items.find((s) => s.id === world.controlledShipId);
  const stop = stopOf(memory.stop, world, pilot, steps);
  const song = songOf(memory.song, world, pilot, steps);
  const orders = memory.orders + obeyedIn(before, world, pilot);
  const earned: Record<Mark, boolean> = {
    bones: (stop?.gens ?? 0) >= STOP_GENS,
    mercy: isMercy(world),
    listened: song >= SONG_GENS,
    obeyed: orders === TRUE_ORDERS,
  };
  const fresh = ALL.filter((m) => earned[m] && !(m in memory.marks));
  const marks = {
    ...memory.marks,
    ...Object.fromEntries(fresh.map((m) => [m, lineFor(world)])),
  };
  return { marks, stop, song, orders };
};

/** What the results say, in the order of the story. */
export const remembered = (marks: Marks): readonly string[] =>
  ALL.filter((m) => m in marks).map((m) => MARKS[m]);
