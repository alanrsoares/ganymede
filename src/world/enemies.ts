// Crafted enemy blueprints for authored stages: named, readable shmup roles
// bundling hull class, level, emitter pattern, and flight choreography.
// Stages compose these with `wave(at, x, ENEMY_*, overrides)` so every enemy
// type has a consistent identity across stages instead of ad-hoc stat bags.

import type { HorrorId } from "~/hull/horrors";
import { RITE_GENS } from "./calls";
import {
  type Archetype,
  BOLT_BARB,
  BOLT_EYE,
  BOLT_HOOK,
  BOLT_LARVA,
  BOLT_SCALE,
  BOLT_SPIT,
  BOLT_SPLINTER,
  BOLT_SPORE,
  BOLT_TOOTH,
  type Called,
  type Emitter,
  type FormationShape,
  type FortSpec,
  type PickupKind,
  type StageEntry,
  type StagePathKind,
} from "./types";

/**
 * The body a stage hostile wears. It follows the emitter, so a pilot who has
 * met a body once knows its bullet pattern on sight, on every stage.
 */
const EMITTER_SKINS: Partial<Record<Emitter, HorrorId>> = {
  burst: "gaunt",
  spread: "fanshell",
  curtain: "fanshell",
  sweep: "mantle",
  ring: "bloom",
  spiral: "whorl",
  vortex: "whorl",
  cross: "cairn",
  shotgun: "gullet",
  "aimed-fan": "seer",
};

export const skinFor = (hull: Archetype, emitter?: Emitter): HorrorId =>
  (emitter && EMITTER_SKINS[emitter]) ?? (hull === "scout" ? "mite" : "leech");

const EMITTER_SHOTS: Partial<Record<Emitter, number>> = {
  burst: BOLT_BARB,
  spread: BOLT_SCALE,
  curtain: BOLT_SCALE,
  sweep: BOLT_LARVA,
  ring: BOLT_SPORE,
  spiral: BOLT_HOOK,
  vortex: BOLT_HOOK,
  cross: BOLT_SPLINTER,
  shotgun: BOLT_TOOTH,
  "aimed-fan": BOLT_EYE,
  rank: BOLT_SPLINTER,
  flail: BOLT_BARB,
  doors: BOLT_SCALE,
  teeth: BOLT_TOOTH,
  ruin: BOLT_SPORE,
};

/** The living shot a horror spits. It follows the emitter, like the body. */
export const shotFor = (emitter?: Emitter): number =>
  (emitter && EMITTER_SHOTS[emitter]) ?? BOLT_SPIT;

export interface EnemyBlueprint {
  readonly name: string;
  readonly hull: Archetype;
  readonly level: number;
  readonly shape: FormationShape;
  readonly count: number;
  readonly path: StagePathKind;
  readonly emitter?: Emitter;
  readonly holdY?: number;
  readonly holdGens?: number;
}

/** Fast fragile popcorn swarm that sweeps across lanes. */
export const ENEMY_WASP: EnemyBlueprint = {
  name: "Wasp",
  hull: "scout",
  level: 1,
  shape: "column",
  count: 4,
  path: "swoop-right",
};

/** Dive-braking sniper: drops fast, halts briefly for a 3-round burst, dives out. */
export const ENEMY_LANCER: EnemyBlueprint = {
  name: "Lancer",
  hull: "interceptor",
  level: 2,
  shape: "line",
  count: 2,
  path: "dive",
  emitter: "burst",
};

/** Hovering lane-holder projecting a fixed 5-way down-stage spread fan. */
export const ENEMY_AEGIS: EnemyBlueprint = {
  name: "Aegis",
  hull: "fighter",
  level: 2,
  shape: "line",
  count: 2,
  path: "hover",
  holdY: 62,
  holdGens: 200,
  emitter: "spread",
};

/** Strafing gunship sweeping twin bullet curtains horizontally across the corridor. */
export const ENEMY_WEAVER: EnemyBlueprint = {
  name: "Weaver",
  hull: "fighter",
  level: 2,
  shape: "line",
  count: 2,
  path: "strafe",
  holdY: 56,
  holdGens: 200,
  emitter: "sweep",
};

/** Heavy radial anchor firing rotating 10-way rings — prime bullet-cancel target. */
export const ENEMY_LOTUS: EnemyBlueprint = {
  name: "Lotus",
  hull: "heavy",
  level: 3,
  shape: "line",
  count: 1,
  path: "hover",
  holdY: 60,
  holdGens: 210,
  emitter: "ring",
};

/** Pinwheel mini-boss heavy firing continuous 4-arm rotating spirals. */
export const ENEMY_CYCLONE: EnemyBlueprint = {
  name: "Cyclone",
  hull: "heavy",
  level: 3,
  shape: "line",
  count: 1,
  path: "hover",
  holdY: 58,
  holdGens: 220,
  emitter: "spiral",
};

/** Strafing grid fortress firing alternating + and × 4-way cross bursts. */
export const ENEMY_BASTION: EnemyBlueprint = {
  name: "Bastion",
  hull: "heavy",
  level: 3,
  shape: "line",
  count: 1,
  path: "strafe",
  holdY: 56,
  holdGens: 220,
  emitter: "cross",
};

/** Aggressive pincer flanker firing dense 7-way aimed shotgun volleys. */
export const ENEMY_REAPER: EnemyBlueprint = {
  name: "Reaper",
  hull: "interceptor",
  level: 3,
  shape: "echelon",
  count: 2,
  path: "pincer",
  emitter: "shotgun",
};

/** Place one crafted enemy blueprint at `(at, x)` with optional per-beat tweaks. */
export const wave = (
  at: number,
  x: number,
  bp: EnemyBlueprint,
  overrides: Partial<Omit<StageEntry, "at" | "x">> & {
    readonly drop?: PickupKind;
  } = {},
): StageEntry => ({
  at,
  x,
  shape: bp.shape,
  count: bp.count,
  hull: bp.hull,
  level: bp.level,
  path: bp.path,
  ...(bp.emitter ? { emitter: bp.emitter } : {}),
  ...(bp.holdY !== undefined ? { holdY: bp.holdY } : {}),
  ...(bp.holdGens !== undefined ? { holdGens: bp.holdGens } : {}),
  ...overrides,
});

/** Place an enemy base at `(at, x)`. It always pays, because the pilot has to
 * stop and work for it. The core fires `emitter` once it lies open. */
export const base = (
  at: number,
  x: number,
  fort: FortSpec,
  emitter: Emitter,
  drop: PickupKind,
): StageEntry => ({
  at,
  x,
  shape: "line",
  count: 1,
  hull: "heavy",
  level: 3,
  path: "moored",
  emitter,
  drop,
  fort,
});

/** Serpent file that weaves down a lane, spitting straight at the pilot. */
export const ENEMY_LEECH: EnemyBlueprint = {
  name: "Leech",
  hull: "interceptor",
  level: 2,
  shape: "column",
  count: 3,
  path: "sine",
};

/** Silent singer in a seal. Alone it is harmless; what it calls is not. */
export const ENEMY_CALLER: EnemyBlueprint = {
  name: "Caller",
  hull: "heavy",
  level: 3,
  shape: "line",
  count: 1,
  path: "hover",
  holdY: 88, // low enough that its whole seal clears the bar on a phone
  holdGens: RITE_GENS,
};

// What callers bring: a body of its own, but shots that the pilot already knows.
export const SHOGGOTH: Called = {
  name: "Shoggoth",
  skin: "shoggoth",
  emitter: "cross",
  path: "strafe",
  hp: 14,
  radius: 12,
};
export const DARK_YOUNG: Called = {
  name: "Dark Young",
  skin: "darkyoung",
  emitter: "shotgun",
  path: "strafe",
  hp: 16,
  radius: 13,
};
export const BYAKHEE: Called = {
  name: "Byakhee",
  skin: "byakhee",
  emitter: "sweep",
  path: "strafe",
  hp: 14,
  radius: 12,
};

/** Drifting brain that fans three aimed bolts from its crown of eyes. */
export const ENEMY_SEER: EnemyBlueprint = {
  name: "Seer",
  hull: "fighter",
  level: 3,
  shape: "line",
  count: 1,
  path: "strafe",
  holdY: 58,
  holdGens: 200,
  emitter: "aimed-fan",
};

/** Shell that lowers a wide wall whose gaps shift between beats. */
export const ENEMY_VEIL: EnemyBlueprint = {
  name: "Veil",
  hull: "fighter",
  level: 3,
  shape: "line",
  count: 1,
  path: "hover",
  holdY: 52,
  holdGens: 210,
  emitter: "curtain",
};
