// What the Hound does in one tick (world/hound.ts says where and when): it smokes
// in a corner, it is on its way, and a wound of one of the pack is one of all.

import { FADE, PACE, runsOf, splitOf, strideOf } from "~/world/hound";
import { SCORE_KILL } from "~/world/tuning";
import type {
  HoundRun,
  LightCycle,
  Mutable,
  StageBossState,
} from "~/world/types";
import { killShip, type TickCtx } from "./context";
import { beats } from "./court";

type Ship = Mutable<LightCycle>;

/** The rest of the pack fold out of the first one. None of them dies alone: the
 * floor keeps what a shot does to it for the one bar. */
const breed = (ctx: TickCtx, body: Ship, most: number): number[] =>
  Array.from({ length: most - 1 }, () => {
    const id = ctx.nextId++;
    ctx.spawned.push({ ...body, id, hp: body.maxHp, hpFloor: 0.01 });
    return id;
  });

/** What one of the pack lost comes off the one bar. The body that the last shot
 * struck is the one that dies. */
const shareWounds = (
  ctx: TickCtx,
  boss: StageBossState,
  body: Ship,
  pack: readonly Ship[],
): void => {
  for (const s of pack) {
    const lost = s.maxHp - s.hp;
    if (s === body || lost <= 0 || body.hp <= 0) continue;
    s.hp = s.maxHp;
    body.hp -= lost;
    if (body.hp > 0) continue;
    const { x, y, vx, vy, dx, dy, angle } = s;
    Object.assign(body, { x, y, vx, vy, dx, dy, angle });
    ctx.boss = { ...boss, body: { ...body } };
    const team = ctx.world.config.run?.playerTeam;
    if (team) ctx.score[team] += SCORE_KILL;
    killShip(ctx, body);
  }
};

const nextRuns = (
  ctx: TickCtx,
  { mini, runs, since = 0 }: StageBossState,
  body: Ship,
  pack: readonly Ship[],
): readonly HoundRun[] => {
  const age = body.stagePath?.age ?? 0;
  const form = body.form ?? 0;
  const { first, every, pack: most } = PACE[form];
  if (pack.length < most)
    return splitOf(body, [body.id, ...breed(ctx, body, most)]);
  const pilot = ctx.moved.find((s) => s.id === ctx.world.controlledShipId);
  const [k] = beats([age - ctx.steps, age], first, every);
  if (k !== undefined && pilot && since < (mini?.stay ?? 0))
    return runsOf(
      form,
      k,
      first + k * every,
      pilot,
      pack.map((s) => s.id),
    );
  return (runs ?? []).filter((r) => age < r.home + FADE);
};

const place = (s: Ship, run: HoundRun | undefined, age: number): void => {
  if (!s.stagePath) return;
  const { open, ...at } = run ? strideOf(run, age) : { open: 0 };
  Object.assign(s, at);
  s.stagePath = { ...s.stagePath, open };
};

export const resolveHound = (ctx: TickCtx): void => {
  const { boss, moved } = ctx;
  if (boss?.mini?.skin !== "hound") return;
  const body = moved.find((s) => s.id === boss.shipId);
  if (body?.stagePath?.kind !== "pounce") {
    // While it changes it is on no line, and no smoke may say that it is.
    if (boss.runs) ctx.boss = { ...boss, runs: undefined };
    return;
  }
  const pack = moved.filter((s) => s.skin === body.skin);
  shareWounds(ctx, boss, body, pack);
  if (body.hp <= 0) return;
  const runs = nextRuns(ctx, boss, body, pack);
  for (const s of pack)
    place(
      s,
      runs.find((r) => r.ship === s.id),
      body.stagePath.age,
    );
  ctx.boss = { ...boss, runs };
};
