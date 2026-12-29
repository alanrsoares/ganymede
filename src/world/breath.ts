// The water of the trench breathes (docs/stages.md): it draws in to the middle,
// then pushes out to the walls, and it takes the pilot, the shots and the drops
// with it. At the Door the window stands still, and the middle is the door.
//
// Everything here follows from the age of the run, the cells flown and the gens
// since the window stopped. So what carries the pilot (tick/breath.ts) is what
// the picture shows, and a batch of gens moves things as far as single ones.

import { clamp01 } from "~/engine/physics";
import {
  FLIP_RESUME_GENS,
  LANDING_HALT_GENS,
  SCROLL_FIELD_W,
  SCROLL_RATE,
} from "./scroll";
import {
  ARENA,
  type StageLanding,
  type StageScript,
  type World,
} from "./types";

/** Gens of one breath: half of it in, then half of it out. */
export const BREATH_GENS = 312;
/** The ice turns this many gens before the rest. */
const ICE_LEAD = 52;
/** How near a breath draws things: to exp(-DEPTH) of their way from the middle.
 * At the wall that is 0.97 cells a gen at most, and the slowest hull flies at
 * 1.05 with the rank that this stage starts with. */
const DEPTH = 0.4;
/** Cells over which the water wakes. */
const WAKE = 40;

const TURN = (Math.PI * 2) / BREATH_GENS;
const smooth = (t: number): number => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** The Door. Angles are from straight down, and + is to the right. */
export const DOOR = {
  deep: 0.34, // of the window: where its middle stands
  reach: 0.32, // of the window: how far the light that burns comes out
  lanes: [-0.42, 0.42, -0.34], // the dark one of each breath
  half: 0.3, // of a lane, in radians
  swing: 44, // gens into a breath, when the lane moves to its next place
  first: 166, // gens into a breath: the first ring
  every: 26,
  rings: 2, // and one more with each breath
  shots: 40,
  core: 20, // cells from the middle of the door to where a ring starts
  speed: 1.7,
} as const;
const DOOR_GENS = BREATH_GENS * DOOR.lanes.length;
/** Gens for the last ring to leave the window before it moves again. */
const CLEAR_GENS = 60;

/** The landing of a stage at its Door. */
export const doorLanding = (at: number): StageLanding => ({
  at,
  gens: LANDING_HALT_GENS + DOOR_GENS + CLEAR_GENS,
  orders: [],
});

type Clock = Pick<World, "age" | "config" | "scrollY" | "landed">;

const stageOf = (world: Clock): StageScript | undefined =>
  world.config.run?.stage;

/** Gens since the window began to brake for the Door, and below 0 before that. */
const braked = ({ landed, scrollY }: Clock, at: number): number =>
  landed ?? -(at + scrollY) / SCROLL_RATE;

/** Gens since the first breath of the Door began. */
const doorAge = (world: Clock): number => {
  const { landing, breath } = stageOf(world) ?? {};
  return landing && breath !== undefined
    ? braked(world, landing.at) - LANDING_HALT_GENS
    : Number.NEGATIVE_INFINITY;
};

/** How much the open water moves near a landing: it holds its breath there. */
const calm = (since: number, gens: number): number => {
  if (since < 0) return 1;
  return since < LANDING_HALT_GENS
    ? 1 - since / LANDING_HALT_GENS
    : clamp01((since - gens) / FLIP_RESUME_GENS);
};

/** Breath clock in gens, shifted so cell 0 always starts at phase 0. */
export const breathAge = (world: Clock): number => {
  const run = world.config.run;
  const cruise = run?.skipCruise ? 0 : (run?.stage?.cruise ?? 0);
  return world.age - cruise / SCROLL_RATE;
};

/** How far in the water has drawn things, 0..DEPTH, `ahead` gens from now. */
export const drawnIn = (world: Clock, ahead = 0): number => {
  const stage = stageOf(world);
  if (stage?.breath === undefined) return 0;
  const at = doorAge(world) + ahead;
  const drawn = (t: number) => (DEPTH * (1 - Math.cos(TURN * t))) / 2;
  if (at >= 0 && at < DOOR_GENS) return drawn(at);
  const flown = ahead * SCROLL_RATE - world.scrollY;
  const woken = clamp01((flown - stage.breath) / WAKE);
  const { landing } = stage;
  const still = landing ? calm(at + LANDING_HALT_GENS, landing.gens) : 1;
  return drawn(breathAge(world) + ahead) * woken * still;
};

/** The same for the ice, which goes ahead. Below 0 if the door draws it, and not
 * the middle of the window. */
export const iceOf = (world: Clock, ahead = 0): number => {
  const at = doorAge(world) + ICE_LEAD + ahead;
  const k = drawnIn(world, ICE_LEAD + ahead);
  return at >= 0 && at < DOOR_GENS ? -k : k;
};

/** How far the ice shuts the ways through a belt (belts.ts), 0..1. */
export const iceShuts = (world: Clock, ahead = 0): number =>
  Math.max(0, iceOf(world, ahead)) / DEPTH;

/** Is the open water on its way in? */
export const drawsIn = (world: Clock): boolean => {
  const t = breathAge(world);
  return ((t % BREATH_GENS) + BREATH_GENS) % BREATH_GENS < BREATH_GENS / 2;
};

export interface Door {
  readonly x: number;
  readonly y: number;
  /** Gens into this breath, and how many came before it. */
  readonly t: number;
  readonly breath: number;
  /** How far its leaves are apart, 0..1. */
  readonly open: number;
  /** Cells that the light which burns comes out: only on the breath in. */
  readonly glare: number;
  /** Where the dark lane lies. A ring has its gap there. */
  readonly lane: number;
}

const openAt = (t: number): number =>
  smooth(clamp01(t / 100)) * smooth(clamp01((BREATH_GENS - t) / 26));
const glareAt = (t: number): number =>
  smooth(clamp01(t / 110)) * smooth(clamp01((BREATH_GENS / 2 - t) / 16));

const laneAt = (breath: number, t: number): number => {
  const to = DOOR.lanes[breath];
  const from = DOOR.lanes[breath - 1] ?? to;
  return mix(from, to, smooth(clamp01((t - DOOR.swing) / 20)));
};

/** The Door, while it breathes. */
export const doorOf = (world: Clock): Door | null => {
  const age = doorAge(world);
  if (age < 0 || age >= DOOR_GENS) return null;
  const breath = Math.floor(age / BREATH_GENS);
  const t = age - breath * BREATH_GENS;
  return {
    x: SCROLL_FIELD_W / 2,
    y: ARENA.y0 + DOOR.deep * ARENA.h,
    t,
    breath,
    open: openAt(t),
    glare: glareAt(t) * DOOR.reach * ARENA.h,
    lane: laneAt(breath, t),
  };
};

/** Does the window brake for the Door? */
export const doorNears = (world: Clock): boolean => {
  const age = doorAge(world);
  return age < 0 && age >= -LANDING_HALT_GENS;
};

/** Is the water new to the pilot: from the first turn of the ice, two breaths? */
export const breathIsNew = ({ config, scrollY }: World): boolean => {
  const { breath = Number.POSITIVE_INFINITY } = config.run?.stage ?? {};
  const flown = -scrollY - breath;
  return (
    flown >= -ICE_LEAD * SCROLL_RATE && flown < 2 * BREATH_GENS * SCROLL_RATE
  );
};

interface Spot {
  readonly x: number;
  readonly y: number;
}

/** Where the water takes a thing in the next `steps` gens. Null in still water. */
export const waterOf = (
  world: Clock,
  steps: number,
): ((at: Spot) => Spot) | null => {
  const k = Math.exp(drawnIn(world) - drawnIn(world, steps));
  if (k === 1) return null;
  const door = doorOf(world);
  const mid = SCROLL_FIELD_W / 2;
  return ({ x, y }) => ({
    x: mid + (x - mid) * k,
    y: door ? door.y + (y - door.y) * k : y,
  });
};
