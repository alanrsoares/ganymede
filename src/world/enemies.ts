// Crafted enemy blueprints for authored stages: named, readable shmup roles
// bundling hull class, level, emitter pattern, and flight choreography.
// Stages compose these with `wave(at, x, ENEMY_*, overrides)` so every enemy
// type has a consistent identity across stages instead of ad-hoc stat bags.

import type {
  Archetype,
  Emitter,
  FormationShape,
  PickupKind,
  StageEntry,
  StagePathKind,
} from "./types";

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
