// What a run remembers of its pilot. A mark is earned by flying, never from a
// menu, and it changes words only (src/ui/lines.ts). It lives outside the sim,
// so no saved or recorded run depends on it.

import { CHAPTERS } from "~/story/relay";
import {
  givesWay,
  isMemo,
  type LineId,
  lineFor,
  spokenFor,
  UP_GENS,
  wreckSays,
} from "~/ui/lines";
import {
  ARENA,
  type LightCycle,
  type PathId,
  SCROLL_RATE,
  STAGE_ONE,
  type World,
} from "~/world";
import { bonesOn, stops } from "~/world/bones";
import { breathIsNew, waterOf } from "~/world/breath";
import { riteShare } from "~/world/calls";
import type { LastFlight } from "./lastFlight";
import { type Wreck, wreckAfter } from "./wreck";

/** Each mark in the order of the story, and what the results say of it. */
export const MARKS = {
  bones: "You waited behind the bones.",
  mercy: "You left the lost patrol alive.",
  answered: "You held your fire when it spoke.",
  carried: "You let the water take you.",
  listened: "You stayed near the song.",
  obeyed: "You stood where CONTROL said.",
} as const;
export type Mark = keyof typeof MARKS;
const ALL = Object.keys(MARKS) as Mark[];

/** What a line can ask for: a mark, that another pilot flew before this one, or
 * the mode. The stage mode is how the moon dreams the story. */
export type Need = Mark | "follows" | "story" | "dream";

/** The marks that a run has, each with the line that was up when it came. That
 * line keeps its words: the mark counts from the next one on. */
export type Marks = Readonly<Partial<Record<Mark, LineId | null>>>;

/** What the pilot did that a voice answers: held fire once, held it again, or
 * let the water take the ship. */
export type Deed = "heard" | "again" | "carried";

export interface Memory {
  readonly marks: Marks;
  /** Where on the screen the pilot stopped behind a bone, and for how long. */
  readonly stop: { x: number; y: number; gens: number } | null;
  /** Gens near the singer that sings now. */
  readonly song: number;
  /** Orders of CONTROL that the pilot obeyed. */
  readonly orders: number;
  /** Gens of fire held while the Seraph asks for it. */
  readonly held: number;
  /** Gens with the stick let go, and how far the water took the ship. */
  readonly drift: { readonly gens: number; readonly cells: number };
  /** The answer to a deed, and the age of the stage at which it began. It waits,
   * with no age, while somebody else speaks. `over` is the line that it broke
   * into. */
  readonly reply: {
    readonly to: Deed;
    readonly at: number | null;
    readonly over?: LineId | null;
  } | null;
  /** The memos of this run, in the order in which they came. */
  readonly memos: readonly LineId[];
  /** Did another pilot fly before this one? */
  readonly follows: boolean;
  /** What is left of that pilot, until it has gone by. */
  readonly wreck: Wreck | null;
  /** The path that was chosen on the way down. The next stage asks for it. */
  readonly path: PathId | null;
  /** Is this run a chapter of the story mode (src/story/relay.ts)? */
  readonly story: boolean;
  /** The age of the stage at which the boss came to the words of its form. */
  readonly wordsAt: number | null;
}

const NO_DRIFT = { gens: 0, cells: 0 };
export const NO_MEMORY: Memory = {
  marks: {},
  stop: null,
  song: 0,
  orders: 0,
  held: 0,
  drift: NO_DRIFT,
  reply: null,
  memos: [],
  follows: false,
  wreck: null,
  path: null,
  story: false,
  wordsAt: null,
};

/** What a new run knows of the one before it. After a win there is no wreck. */
export const memoryAfter = (last: LastFlight | null): Memory => ({
  ...NO_MEMORY,
  follows: last !== null,
  wreck:
    last && !last.won
      ? {
          hull: last.hull,
          level: last.grown.playerLevel,
          memo: last.memo,
          at: null,
        }
      : null,
});

/** A chapter starts with no marks, and with the ship of the pilot before. */
export const memoryOf = (chapter: number): Memory => {
  const before = CHAPTERS[chapter - 1];
  return {
    ...NO_MEMORY,
    story: true,
    wreck: before
      ? {
          hull: before.hull,
          level: before.stage.kit?.rank ?? 2,
          memo: CHAPTERS[chapter].recorder,
          at: null,
          relay: true,
        }
      : null,
  };
};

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

/** From the first word of the Seraph in a new form to its first shot. */
const HUSH_GENS = 94;
const HELD_GENS = 40;

/** One second with the stick let go: two cost a hurt pilot a life now and then.
 * In the middle the water moves nothing. */
const DRIFT_GENS = 52;
const DRIFT_CELLS = 8;

/** Cells that an answer needs before the next line of the stage. */
const REPLY_CELLS = 150;
/** The same for the whole of a memo. */
const MEMO_CELLS = UP_GENS * SCROLL_RATE;

type Pilot = LightCycle | undefined;

/** Would a bone stop a shot that falls straight at the ship? One that is still
 * over the top of the screen is no cover, and a wreck is no bone: the lines that
 * this earns speak of bones. */
const isBehind = (world: World, { x, y }: LightCycle): boolean =>
  bonesOn(world).some((bone) => {
    if (bone.ship) return false;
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

const formOf = ({ boss, ships }: World): number =>
  ships.items.find((s) => s.id === boss?.shipId)?.form ?? 0;

/** A later phase of the same form starts the clock of the boss again, so the age
 * from the first one stays. */
const wordsAtOf = (was: Memory["wordsAt"], world: World): number | null => {
  const spoken = spokenFor(world, formOf(world));
  return spoken === Infinity ? was : world.age - spoken;
};

/** Has the Seraph changed, and does it speak and not fire yet? The other bosses
 * have no answer to a pilot who holds fire. */
const isAsking = (world: World): boolean => {
  const form = formOf(world);
  if (world.config.run?.stage?.name !== STAGE_ONE.name || !form) return false;
  const spoken = spokenFor(world, form);
  return spoken >= 0 && spoken < HUSH_GENS;
};

const heldOf = (
  held: number,
  world: World,
  pilot: Pilot,
  steps: number,
): number => {
  if (!pilot || !isAsking(world)) return 0;
  // Once is enough for one change, whatever the trigger does after it.
  return held >= HELD_GENS || !world.controlKeys.space ? held + steps : 0;
};

const isSteered = ({ controlKeys: k }: World): boolean =>
  k.up || k.down || k.left || k.right || !!k.sx || !!k.sy;

const driftOf = (
  { gens, cells }: Memory["drift"],
  before: World,
  world: World,
  pilot: Pilot,
  steps: number,
): Memory["drift"] => {
  if (!pilot || !breathIsNew(world) || isSteered(world)) return NO_DRIFT;
  const was = before.ships.items.find((s) => s.id === pilot.id) ?? pilot;
  const to = waterOf(before, steps)?.(was) ?? was;
  // The water takes no ship through a wall, and not all that moves one is water.
  const moved = Math.min(Math.abs(to.x - was.x), Math.abs(pilot.x - was.x));
  return { gens: gens + steps, cells: cells + moved };
};

/** Does nobody speak now, or for so many cells from here? A boss that cries has
 * its words still to say. */
const isQuiet = (world: World, cells: number): boolean =>
  !lineFor(world) &&
  !lineFor({ ...world, scrollY: world.scrollY - cells }) &&
  !(world.boss && !world.boss.mini && spokenFor(world, formOf(world)) < 0);

/** May an answer begin? All is quiet, or its own voice has said enough and no
 * other line comes soon. */
const isTurn = (world: World, up: LineId | null): boolean => {
  if (!up) return isQuiet(world, REPLY_CELLS);
  const next = lineFor({ ...world, scrollY: world.scrollY - REPLY_CELLS });
  return givesWay(world, up) && (next === null || next === up);
};

/** The next line of the stage ends an answer. */
const replyOf = (
  reply: Memory["reply"],
  world: World,
  memory: Memory,
): Memory["reply"] => {
  if (!reply) return null;
  const up = lineFor(world);
  if (reply.at !== null) return up && up !== reply.over ? null : reply;
  const begins = isTurn(world, up) && !wreckSays(world, memory);
  return begins ? { ...reply, at: world.age, over: up } : reply;
};

const memosOf = (
  memos: Memory["memos"],
  said: LineId | null,
): Memory["memos"] =>
  isMemo(said) && !memos.includes(said) ? [...memos, said] : memos;

/** What a voice has to answer since this tick. */
const deedOf = (
  { held: had, marks }: Memory,
  held: number,
  fresh: readonly Mark[],
): Memory["reply"] => {
  if (had < HELD_GENS && held >= HELD_GENS)
    return { to: "answered" in marks ? "again" : "heard", at: null };
  return fresh.includes("carried") ? { to: "carried", at: null } : null;
};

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
  const held = heldOf(memory.held, world, pilot, steps);
  const drift = driftOf(memory.drift, before, world, pilot, steps);
  const earned: Record<Mark, boolean> = {
    bones: (stop?.gens ?? 0) >= STOP_GENS,
    mercy: isMercy(world),
    answered: held >= HELD_GENS,
    carried: drift.gens >= DRIFT_GENS && drift.cells >= DRIFT_CELLS,
    listened: song >= SONG_GENS,
    obeyed: orders === TRUE_ORDERS,
  };
  const fresh = ALL.filter((m) => earned[m] && !(m in memory.marks));
  const wordsAt = wordsAtOf(memory.wordsAt ?? null, world);
  const up = lineFor(world, { ...NO_MEMORY, wordsAt });
  const marks = {
    ...memory.marks,
    ...Object.fromEntries(fresh.map((m) => [m, up])),
  };
  const deed = deedOf(memory, held, fresh) ?? memory.reply;
  const reply = replyOf(deed, world, memory);
  const told = { ...memory, marks, reply, wordsAt };
  // An answer that is over stays in memory. The eye's note hides every other.
  const quiet = () =>
    !lineFor(world, told) && !world.looks && isQuiet(world, MEMO_CELLS);
  return {
    ...{ marks, stop, song, orders, held, drift, reply, wordsAt },
    follows: memory.follows,
    path: memory.path,
    story: memory.story,
    memos: memosOf(memory.memos, lineFor(world, memory)),
    wreck: wreckAfter(memory.wreck, world, pilot, quiet),
  };
};

/** What the results say, in the order of the story. */
export const remembered = (marks: Marks): readonly string[] =>
  ALL.filter((m) => m in marks).map((m) => MARKS[m]);
