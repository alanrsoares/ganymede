// The court of the last stage (docs/black-court.md): when each attack of its
// three masks comes, where it lies, and what warns of it. One rule holds for all
// of them: light on the stone warns, light on the floor is safe.
//
// Everything here follows from the age of the boss's phase, from the gens since
// the window stopped, or from the cells flown. So the sim (tick/court.ts), the
// picture and a replay cannot disagree.

import { LUNGE } from "./boss-motion";
import { cockpitLine } from "./field";
import { SCROLL_RATE } from "./scroll";
import {
  ARENA,
  type ColumnVolley,
  type CourtRite,
  type Emitter,
  type LightCycle,
  type StageBossState,
  type World,
} from "./types";

/** The Pharaoh's order: a level row from the top edge, with one gap. */
export const RANK = {
  first: 96,
  every: 104,
  lit: 52,
  gap: 28, // half of it, in cells
  step: 20,
  speed: 1.8,
} as const;
/** Crook and flail: short rows from both walls, like the teeth of two combs. */
export const FLAIL = {
  first: 66,
  every: 110,
  lit: 52,
  step: 52,
  links: 3,
  beat: 6, // gens from one link to the next
  speed: 1.7,
} as const;
/** The doors: two curved walls leave the sleeves and close on the middle. */
export const DOORS = {
  first: 78,
  every: 260,
  lit: 78,
  pool: 34,
  walls: [6, 96],
  shots: 16,
  beat: 3,
  speed: 1.9,
} as const;
/** The rows of teeth: each one bites at where the pilot was as it opened. */
export const TEETH = {
  first: 40,
  every: 240,
  rows: 4,
  beat: 44,
  speed: 2,
} as const;
/** The fall and the howl, on the clock of the lunge. */
export const RUIN = {
  every: LUNGE.cycle,
  falls: LUNGE.shadow,
  howls: LUNGE.rear,
  reach: 28, // of the stone, in cells
  shots: 34,
  gap: 0.42, // half of it, in radians
  lean: 0.55, // where the gap lies, off straight down
  speed: 1.7,
} as const;
/** The rows that the obelisks of one side send across their half. They are gone
 * before the other side starts to fill, so a pilot may move with the light. */
export const COLUMN = { beat: 20, step: 20, speed: 3, drain: 24 } as const;

const RITES: Record<CourtRite, true> = {
  rank: true,
  flail: true,
  doors: true,
  teeth: true,
  ruin: true,
};
/** An attack of the court keeps its own clock, so it needs no trigger. */
export const isRite = (e: Emitter | undefined): e is CourtRite =>
  e !== undefined && e in RITES;

export interface Attack {
  readonly rite: CourtRite;
  /** Gens since the phase began. */
  readonly age: number;
  readonly from: LightCycle;
  readonly mark?: StageBossState["mark"];
}

/** What the boss does to the pilot now. Nothing, while the mask changes. */
export const attackOf = ({ boss, ships }: World): Attack | null => {
  const from = ships.items.find((s) => s.id === boss?.shipId);
  if (!boss || !from || from.moult !== undefined || !isRite(from.emitter))
    return null;
  const age = from.stagePath?.age ?? 0;
  return { rite: from.emitter, age, from, mark: boss.mark };
};

const mid = (): number => ARENA.x0 + ARENA.w / 2;
/** How far from the middle a safe place may lie, so a slow hull gets there. */
const reach = (most: number): number => Math.min(most, ARENA.w / 2 - 42);
const pick = <T>(all: readonly T[], k: number): T => all[k % all.length];

/** The lane that row `k` leaves open. */
export const laneOf = (k: number): number =>
  mid() + pick([-0.35, 0.55, -0.9, 0.1, 0.9, -0.6, 0.3], k) * reach(90);

/** The heights at which the comb of one side has its teeth in volley `k`. */
export const teethOf = (k: number, side: -1 | 1): number[] => {
  const { step } = FLAIL;
  const off = (k % 2 === 0) === side < 0 ? 0 : step / 2;
  const out: number[] = [];
  for (let y = 24 + off; y < ARENA.h + step / 2; y += step)
    out.push(ARENA.y0 + y);
  return out;
};

const POOLS = [
  [-0.7, 0.72],
  [0.6, 0.77],
  [-0.1, 0.64],
  [0.9, 0.74],
  [-0.4, 0.78],
  [0.35, 0.66],
] as const;
/** Where the light falls in turn `k` of the doors. */
export const poolOf = (k: number): { x: number; y: number } => {
  const [x, y] = pick(POOLS, k);
  return { x: mid() + x * reach(78), y: ARENA.y0 + y * ARENA.h };
};

/** Which way the howl leaves open in turn `k`: +1 is right. The long tentacle
 * leans to the other side. */
export const openSide = (k: number): -1 | 1 => (k % 2 ? 1 : -1);

/** Something drawn on the steps. `lit` runs 0..1 as it comes, and a pool or a
 * stone at 1 stops shots. */
export interface FloorSign {
  readonly kind: "lane" | "rung" | "pool" | "shadow" | "stone";
  readonly x: number;
  readonly y: number;
  readonly hw: number;
  readonly hh: number;
  readonly lit: number;
}

const clamp = (t: number): number => Math.max(0, Math.min(1, t));
interface Clock {
  readonly first: number;
  readonly every: number;
}
const since = (age: number, k: number, { first, every }: Clock): number =>
  age - first - k * every;
/** The turns whose light or whose shots can be on the steps at this age. */
const turns = (age: number, { first, every }: Clock): number[] => {
  const k = Math.floor((age - first) / every);
  return [k - 2, k - 1, k, k + 1].filter((i) => i >= 0);
};

/** The light of turn `k` lies between its own row of shots and the row before
 * it, in cells from where the rows start. So the light at a pilot is always that
 * of the next row to come. */
const between = (
  age: number,
  k: number,
  row: Clock & { readonly speed: number },
  far: number,
  tail = 0,
): readonly [from: number, to: number] => {
  const t = since(age, k, row);
  const before = (t + row.every - tail) * row.speed;
  return [Math.max(0, t * row.speed), k ? Math.min(far, before) : far];
};
/** It comes on over 14 gens, `ahead` gens before the row starts. */
const dawn = (t: number, ahead: number): number => clamp((t + ahead) / 14);

const lanes = (age: number): FloorSign[] =>
  turns(age, RANK).flatMap((k) => {
    const [from, to] = between(age, k, RANK, ARENA.h);
    if (to <= from) return [];
    return {
      kind: "lane",
      x: laneOf(k),
      y: ARENA.y0 + (from + to) / 2,
      hw: RANK.gap,
      hh: (to - from) / 2,
      lit: dawn(since(age, k, RANK), RANK.lit),
    };
  });

/** Half the height that is free between two teeth, less the tooth itself. */
const BETWEEN = FLAIL.step / 2 - 8;
/** Cells over the cockpit line that the widest hull needs. */
const SEAT = 9;
const rungs = (age: number): FloorSign[] =>
  turns(age, FLAIL).flatMap((k) => {
    const tail = FLAIL.beat * (FLAIL.links - 1);
    const [from, to] = between(age, k, FLAIL, ARENA.w / 2, tail);
    if (to <= from) return [];
    const off = ARENA.w / 2 - (from + to) / 2;
    // No light where a pilot cannot fly.
    const low = cockpitLine({ flip: null }) - SEAT;
    return ([-1, 1] as const).flatMap((side) =>
      teethOf(k, side)
        .map((y) => y + FLAIL.step / 2)
        .filter((y) => y <= low)
        .map(
          (y): FloorSign => ({
            kind: "rung",
            x: mid() + side * off,
            y,
            hw: (to - from) / 2,
            hh: BETWEEN,
            lit: dawn(since(age, k, FLAIL), FLAIL.lit),
          }),
        ),
    );
  });

const pools = (age: number): FloorSign[] =>
  turns(age, DOORS).map((k) => {
    const t = since(age, k, DOORS);
    const lit =
      t < 0 ? clamp((t + DOORS.lit) / DOORS.lit) : (DOORS.every - t) / 20 + 1;
    const r = DOORS.pool;
    return { kind: "pool", ...poolOf(k), hw: r, hh: r, lit: clamp(lit) };
  });

const ruins = (age: number, mark: Attack["mark"]): FloorSign[] => {
  if (!mark) return [];
  const t = age % RUIN.every;
  const r = RUIN.reach;
  const fallen = t >= RUIN.falls;
  const lit = fallen ? 1 : t / RUIN.falls;
  return [{ kind: fallen ? "stone" : "shadow", ...mark, hw: r, hh: r, lit }];
};

/** All that lies on the steps now. */
export const floorSigns = (world: World): FloorSign[] => {
  const at = attackOf(world);
  if (!at) return [];
  const signs = {
    rank: lanes,
    flail: rungs,
    doors: pools,
    teeth: () => [],
    ruin: ruins,
  }[at.rite](at.age, at.mark);
  return signs.filter((s) => s.lit > 0);
};

/** Does this stop a shot, and only one of theirs? */
export const stops = ({ kind, lit }: FloorSign): "all" | "theirs" | null =>
  lit < 1 ? null : kind === "stone" ? "all" : kind === "pool" ? "theirs" : null;

/** Room below the stone for a ship to shelter in. */
const SHELTER = 64;
/** Where the next stone falls: on the pilot, but never so low that nobody could
 * hide behind it. */
export const markFor = (
  { boss, ships, controlledShipId }: World,
  body: LightCycle,
): StageBossState["mark"] => {
  if (body.emitter !== "ruin" || body.moult !== undefined) return undefined;
  const turn = (s?: LightCycle) =>
    Math.floor((s?.stagePath?.age ?? 0) / RUIN.every);
  if (boss?.mark && turn(boss.body) === turn(body)) return boss.mark;
  const pilot = ships.items.find((s) => s.id === controlledShipId);
  const low = ARENA.y0 + ARENA.h - SHELTER - RUIN.reach;
  return {
    x: pilot?.x ?? mid(),
    y: Math.min(low, pilot?.y ?? low),
  };
};

/** A volley of one side, and the gens since its columns began to fill. */
export interface LiveVolley extends ColumnVolley {
  readonly t: number;
}

/** The volleys that run now: some by the cells flown, some while the window
 * stands still. */
export const liveVolleys = (world: World): LiveVolley[] => {
  const stage = world.config.run?.stage;
  if (!stage || world.boss) return [];
  const flown = -world.scrollY;
  const standing = world.landed;
  return [
    ...(stage.columns ?? []).map((v) => ({
      ...v,
      t: (flown - v.at) / SCROLL_RATE,
    })),
    ...(standing === undefined ? [] : (stage.landing?.orders ?? [])).map(
      (v) => ({ ...v, t: (standing ?? 0) - v.at }),
    ),
  ].filter(({ t, fill, fire }) => t >= 0 && t < fill + fire + COLUMN.drain);
};

/** How full the columns of a volley are: they fill, burn while they fire, and
 * drain. */
const fullness = ({ t, fill, fire }: LiveVolley): number =>
  t < fill ? t / fill : clamp(1 - (t - fill - fire) / COLUMN.drain);

/** The columns fill for each volley of the flail too, and drain as it flies. */
const flailFill = (age: number): number =>
  Math.max(
    0,
    ...turns(age, FLAIL).map((k) => {
      const t = since(age, k, FLAIL);
      return clamp(t < 0 ? 1 + t / FLAIL.lit : 1 - t / COLUMN.drain);
    }),
  );

/** How full the columns stand on the left and on the right, 0..1. */
export const columnFill = (world: World): readonly [number, number] => {
  const at = attackOf(world);
  if (at?.rite === "flail") {
    const fill = flailFill(at.age);
    return [fill, fill];
  }
  const side = (s: ColumnVolley["side"]) =>
    Math.max(
      0,
      ...liveVolleys(world)
        .filter((v) => v.side === s)
        .map(fullness),
    );
  return [side("left"), side("right")];
};
