// What the Mi-Go does in one tick (world/migo.ts says where and when): it throws
// what it has torn out, and its small ones come in.

import { shotFor } from "~/world/enemies";
import { BUDS, deadShipOf, thrownBy, VOLLEYS } from "~/world/migo";
import { bulletDamageFor } from "~/world/tuning";
import { ARENA, type LightCycle } from "~/world/types";
import type { TickCtx } from "./context";
import { across, loose, type Shot } from "./court";
import { bring } from "./dagon";
import type { MotionState } from "./motion";

/** A fan with its middle on the pilot. */
const fan = (
  form: number,
  from: LightCycle,
  at: LightCycle | undefined,
): Shot[] => {
  const { shots, step, speed } = VOLLEYS[form];
  const aim = at ? Math.atan2(at.x - from.x, at.y - from.y) : 0;
  return Array.from({ length: shots }, (_, i) => {
    const a = aim + (i - (shots - 1) / 2) * step;
    return {
      x: from.x,
      y: from.y,
      vx: Math.sin(a) * speed,
      vy: Math.cos(a) * speed,
      life: across(speed),
    };
  });
};

export const resolveMigo = (ctx: TickCtx, motion: MotionState): void => {
  const { boss, steps } = ctx;
  if (boss?.mini?.skin !== "migo") return;
  const body = ctx.moved.find((s) => s.id === boss.shipId);
  const { kind, age = 0 } = body?.stagePath ?? {};
  if (!body || body.moult !== undefined) return;
  if (kind !== "pick" && kind !== "carry") return;
  ctx.boss = { ...boss, dead: deadShipOf({ boss: { ...boss, body } }) };
  const form = kind === "carry" ? 1 : 0;
  const thrown = thrownBy(form, age);
  if (thrown === thrownBy(form, age - steps)) return;
  const pilot = ctx.moved.find((s) => s.id === ctx.world.controlledShipId);
  loose(motion, fan(form, body, pilot), {
    team: body.colorName,
    rgb: body.color,
    damage: bulletDamageFor(1),
    owner: body.id,
    kind: shotFor("cross"),
  });
  if (thrown % BUDS.every !== 1) return;
  for (const x of [ARENA.x0 + 20, ARENA.x0 + ARENA.w - 20])
    bring(ctx, boss.mini, body, { x, y: ARENA.y0 + 20 }, BUDS.most);
};
