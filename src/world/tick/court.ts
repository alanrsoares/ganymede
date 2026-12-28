// What the court does to the pilot (world/court.ts says when and where): it
// makes the shots of each attack, stops the shots that reach a pool of light or
// a fallen stone, and lets the stone fall.

import { angleTo } from "~/engine/physics";
import {
  attackOf,
  COLUMN,
  DOORS,
  FLAIL,
  floorSigns,
  laneOf,
  liveVolleys,
  openSide,
  RANK,
  RUIN,
  stops,
  TEETH,
  teethOf,
} from "~/world/court";
import { shotFor } from "~/world/enemies";
import { within } from "~/world/math";
import { bulletDamageFor, hitRadius } from "~/world/tuning";
import {
  ARENA,
  BURST_DETONATION,
  type Bullet,
  type CourtRite,
  type Emitter,
  type LightCycle,
  TEAMS,
} from "~/world/types";
import { hit, killShip, type TickCtx } from "./context";
import type { MotionState } from "./motion";

export type Shot = Pick<Bullet, "x" | "y" | "vx" | "vy" | "life">;
type Vec = readonly [x: number, y: number];

/** The beats of a clock in [from, to): beat `k` falls at `first + k * every`. */
export const beats = (
  [from, to]: Vec,
  first: number,
  every: number,
  most = Number.POSITIVE_INFINITY,
): number[] => {
  const out: number[] = [];
  const start = Math.max(0, Math.ceil((from - first) / every));
  for (let k = start; k < most && first + k * every < to; k++) out.push(k);
  return out;
};

const pilotOf = ({ moved, world }: TickCtx): LightCycle | undefined =>
  moved.find((s) => s.id === world.controlledShipId);

/** Gens to cross the window at `speed`, from the top edge or from the boss. */
export const across = (speed: number): number =>
  Math.ceil((ARENA.h + 60) / speed);
/** Gens in which a shot from a wall gets to the middle, where its half ends. */
const toMiddle = (speed: number): number => Math.floor(ARENA.w / 2 / speed);

const rank = (span: Vec): Shot[] =>
  beats(span, RANK.first, RANK.every).flatMap((k) => {
    const { gap, step, speed } = RANK;
    const row: Shot[] = [];
    // Out from the lane on both sides, so the gap is always the same.
    for (const side of [-1, 1])
      for (let x = laneOf(k) + side * gap; ; x += side * step) {
        if (x < ARENA.x0 || x > ARENA.x0 + ARENA.w) break;
        row.push({ x, y: ARENA.y0 - 6, vx: 0, vy: speed, life: across(speed) });
      }
    return row;
  });

const flail = ([from, to]: Vec): Shot[] => {
  const { first, every, links, beat, speed } = FLAIL;
  return Array.from({ length: links }, (_, i) =>
    beats([from, to], first + i * beat, every).flatMap((k) =>
      ([-1, 1] as const).flatMap((side) =>
        teethOf(k, side).map((y) => ({
          x: ARENA.x0 + (side < 0 ? 0 : ARENA.w),
          y,
          vx: -side * speed,
          vy: 0,
          life: toMiddle(speed),
        })),
      ),
    ),
  ).flat();
};

/** Cells from the middle of the monk to the mouth of a sleeve. */
const SLEEVE = 26;
/** The walls sweep in from level, and cross a little under the monk. */
const SWEEP = [1.45, -0.25] as const;
const doors = ([from, to]: Vec, { x, y }: LightCycle): Shot[] => {
  const { first, every, walls, shots, beat, speed } = DOORS;
  return walls.flatMap((wall) =>
    Array.from({ length: shots }, (_, i) => {
      const a = SWEEP[0] + ((SWEEP[1] - SWEEP[0]) * i) / (shots - 1);
      const due = beats([from, to], first + wall + i * beat, every);
      return due.flatMap(() =>
        [-1, 1].map((side) => ({
          x: x + side * SLEEVE,
          y: y + 8,
          vx: side * Math.sin(a) * speed,
          vy: Math.cos(a) * speed,
          life: across(speed),
        })),
      );
    }).flat(),
  );
};

/** Shots in the bite of each row, from the lip inward. */
const BITES = [9, 8, 7, 6] as const;
const teeth = (
  [from, to]: Vec,
  { x, y }: LightCycle,
  at: LightCycle | undefined,
): Shot[] => {
  if (!at) return [];
  const { first, every, rows, beat, speed } = TEETH;
  const far = Math.max(30, Math.hypot(at.x - x, at.y - y));
  return Array.from({ length: rows }, (_, row) =>
    beats([from, to], first + row * beat, every).flatMap(() =>
      Array.from({ length: BITES[row] }, (_, i) => {
        // The row closes as it flies. No two teeth arrive together, or one
        // mistake would cost a whole life.
        const a = (i / BITES[row]) * Math.PI * 2 + row;
        const r = 25 - row * 4;
        const pace = (speed / far) * (1 - 0.035 * i);
        return {
          x: x + Math.cos(a) * r,
          y: y + Math.sin(a) * r,
          vx: (at.x - x - Math.cos(a) * r * 0.8) * pace,
          vy: (at.y - y - Math.sin(a) * r * 0.8) * pace,
          life: across(speed),
        };
      }),
    ),
  ).flat();
};

/** Gens from the first ring of a howl to the second, which fills its holes. */
const ECHO = 6;
const howl = ([from, to]: Vec, { x, y }: LightCycle): Shot[] =>
  [0, 1].flatMap((layer) =>
    beats([from, to], RUIN.howls + layer * ECHO, RUIN.every).flatMap((k) => {
      const { shots, gap, lean, speed } = RUIN;
      const open = openSide(k) * lean;
      return Array.from({ length: shots }, (_, i) => {
        const off = ((i + layer / 2) / shots) * (Math.PI - gap) * 2;
        const a = open + gap + off;
        return {
          x: x + Math.sin(a) * 20,
          y: y + Math.cos(a) * 20,
          vx: Math.sin(a) * speed,
          vy: Math.cos(a) * speed,
          life: across(speed),
        };
      });
    }),
  );

const SHOTS: Record<
  CourtRite,
  (span: Vec, from: LightCycle, pilot: LightCycle | undefined) => Shot[]
> = { rank, flail, doors, teeth, ruin: howl };

type Shooter = Pick<Bullet, "team" | "rgb" | "damage" | "owner" | "kind">;
export const loose = (
  motion: MotionState,
  shots: readonly Shot[],
  by: Shooter,
): void => {
  for (const s of shots) {
    const angle = angleTo([s.vx, s.vy]);
    motion.bullets.push({
      ...s,
      ...by,
      id: motion.bulletId,
      angle,
      bounces: 0,
    });
    motion.bulletId += 1;
  }
};

/** The place itself fires: no ship does. */
export const nobody = ({ world }: TickCtx, as: Emitter): Shooter | null => {
  const { enemyTeams } = world.config.run ?? {};
  const team = TEAMS.find((t) => t.name === enemyTeams?.[0]);
  return team
    ? {
        team: team.name,
        rgb: team.rgb,
        damage: bulletDamageFor(1),
        owner: -1,
        kind: shotFor(as),
      }
    : null;
};

/** Rows from the wall of one side, level with the steps, to the middle. */
const fireColumns = (ctx: TickCtx, motion: MotionState): void => {
  const stone = nobody(ctx, "rank");
  if (!stone) return;
  const { beat, step, speed } = COLUMN;
  for (const { t, fill, fire, side } of liveVolleys(ctx.world)) {
    const due = beats([t - ctx.steps, t], fill, beat, Math.ceil(fire / beat));
    const way = side === "left" ? 1 : -1;
    const shots = due.flatMap((k) => {
      const row: Shot[] = [];
      for (let y = 10 + (k % 2) * (step / 2); y < ARENA.h; y += step)
        row.push({
          x: way > 0 ? ARENA.x0 : ARENA.x0 + ARENA.w,
          y: ARENA.y0 + y,
          vx: way * speed,
          vy: 0,
          life: toMiddle(speed),
        });
      return row;
    });
    loose(motion, shots, stone);
  }
};

/** Pools of light, and the stone, take the shots that reach them. */
const stopShots = (ctx: TickCtx, motion: MotionState): void => {
  const mine = ctx.world.config.run?.playerTeam;
  for (const sign of floorSigns(ctx.world)) {
    const what = stops(sign);
    if (!what) continue;
    motion.bullets = motion.bullets.filter(
      (b) =>
        (what === "theirs" && b.team === mine) ||
        !within(b.x, b.y, sign.x, sign.y, sign.hw),
    );
  }
};

/** What falls on a place hurts all that is there, but not who let it fall. */
export const crush = (
  ctx: TickCtx,
  { x, y }: { readonly x: number; readonly y: number },
  reach: number,
  damage: number,
  by: number,
): void => {
  for (const s of ctx.moved) {
    if (s.id === by || ctx.removed.has(s.id)) continue;
    if (!within(s.x, s.y, x, y, reach + hitRadius(s))) continue;
    hit(ctx, s, damage, "melee");
    if (s.hp <= 0) killShip(ctx, s);
  }
};

const STONE_DAMAGE = 3;
const dropStone = (ctx: TickCtx, boss: LightCycle): void => {
  const mark = ctx.world.boss?.mark;
  if (!mark) return;
  ctx.burstAt.push({ ...mark, kind: BURST_DETONATION });
  crush(ctx, mark, RUIN.reach, STONE_DAMAGE, boss.id);
};

export const resolveCourt = (ctx: TickCtx, motion: MotionState): void => {
  fireColumns(ctx, motion);
  const at = attackOf(ctx.world);
  // Where it is now: its own shots leave from the body that the pilot sees.
  const boss = at && ctx.moved.find((s) => s.id === at.from.id);
  if (!at || !boss) return;
  const span: Vec = [at.age, at.age + ctx.steps];
  loose(motion, SHOTS[at.rite](span, boss, pilotOf(ctx)), {
    team: boss.colorName,
    rgb: boss.color,
    damage: bulletDamageFor(boss.level),
    owner: boss.id,
    kind: shotFor(at.rite),
  });
  if (at.rite === "ruin" && beats(span, RUIN.falls, RUIN.every).length > 0)
    dropStone(ctx, boss);
  stopShots(ctx, motion);
};
