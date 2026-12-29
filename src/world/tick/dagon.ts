// What Father Dagon does in one tick (world/dagon.ts says where and when): his
// ice comes down, he throws more or takes his next row, and his people come in
// with him.

import { BREATH_GENS, breathAge } from "~/world/breath";
import { aimOf, entryOf, SWIM, THROW, takeRow } from "~/world/dagon";
import { placeShip } from "~/world/factory";
import { wrapY } from "~/world/math";
import { isUnder } from "~/world/mini-boss";
import {
  BURST_ROCK,
  type IceFall,
  type LightCycle,
  type MiniBossSpec,
  TEAMS,
} from "~/world/types";
import type { TickCtx } from "./context";
import { beats, crush } from "./court";

/** One of the people of a mini-boss, if there are not too many of them. */
export const bring = (
  ctx: TickCtx,
  { brood }: MiniBossSpec,
  { colorName }: LightCycle,
  { x, y }: { readonly x: number; readonly y: number },
  most: number,
): void => {
  const here = [...ctx.moved, ...ctx.spawned].filter(
    (s) => s.skin === brood && !ctx.removed.has(s.id),
  );
  const team = TEAMS.find((t) => t.name === colorName);
  if (!team || here.length >= most) return;
  const ship = placeShip(ctx.nextId, x, y, 1, "scout", team);
  ctx.spawned.push({ ...ship, skin: brood });
  ctx.nextId += 1;
};

const throwIce = (
  ctx: TickCtx,
  pilot: LightCycle | undefined,
  age: number,
): IceFall[] =>
  Array.from({ length: pilot ? THROW.blocks : 0 }, (_, i) =>
    beats(
      [age - ctx.steps, age],
      THROW.first + i * THROW.beat,
      THROW.every,
    ).map((k) => ({
      ...aimOf(ctx.world, pilot as LightCycle, k, i),
      left: THROW.air,
      ...(i === THROW.blocks - 1 ? { holds: true } : {}),
    })),
  ).flat();

const land = (
  ctx: TickCtx,
  mini: MiniBossSpec,
  body: LightCycle,
  { x, y, holds }: IceFall,
): void => {
  ctx.burstAt.push({ x, y, kind: BURST_ROCK, reach: THROW.reach * 2 });
  crush(ctx, { x, y }, THROW.reach, THROW.damage, body.id);
  // Nobody comes in while he goes down: they would leave with him at once.
  if (holds && !isUnder(body)) bring(ctx, mini, body, { x, y }, SWIM.most);
};

/** He takes the row, and two of his people come in with him. */
const swim = (
  ctx: TickCtx,
  mini: MiniBossSpec,
  body: LightCycle,
  pilot: LightCycle | undefined,
): void => {
  const { world, steps } = ctx;
  const t = breathAge(world);
  const due = (at: number) => beats([t, t + steps], at, BREATH_GENS).length > 0;
  if (ctx.boss && due(SWIM.set))
    ctx.boss = { ...ctx.boss, row: takeRow(world, body, pilot) };
  const row = ctx.boss?.row;
  if (!row || !due(SWIM.out + SWIM.lap / 2)) return;
  for (const side of [-1, 1])
    bring(
      ctx,
      mini,
      body,
      { x: entryOf(row), y: wrapY(row.y + side * SWIM.reach) },
      SWIM.most,
    );
};

export const resolveDagon = (ctx: TickCtx): void => {
  const { boss } = ctx;
  if (boss?.mini?.skin !== "dagon") return;
  const { mini, falls = [] } = boss;
  const body = ctx.moved.find((s) => s.id === boss.shipId);
  const pilot = ctx.moved.find((s) => s.id === ctx.world.controlledShipId);
  if (!body) return;
  const down = falls.map((f) => ({ ...f, left: f.left - ctx.steps }));
  for (const f of down) if (f.left <= 0) land(ctx, mini, body, f);
  const { kind, age = 0 } = body.stagePath ?? {};
  const more = kind === "cling" ? throwIce(ctx, pilot, age) : [];
  ctx.boss = { ...boss, falls: [...down.filter((f) => f.left > 0), ...more] };
  if (kind === "swim") swim(ctx, mini, body, pilot);
};
