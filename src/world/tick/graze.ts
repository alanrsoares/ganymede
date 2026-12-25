// The graze: an enemy bolt that passes the pilot's hull without touching it.
// It pays in score, fuel, Break charge and time on the kill chain, so the
// dangerous line through a fight is also the rich one.

import { deltaX, deltaY, within } from "~/world/math";
import {
  BULLET_RADIUS,
  GRAZE_BAND,
  GRAZE_FUEL,
  hitRadius,
} from "~/world/tuning";
import type { LightCycle, Mutable } from "~/world/types";
import type { TickCtx } from "./context";
import type { MotionState } from "./motion";
import type { ProjectileState } from "./projectiles";

/** The pilot of a run, while bolts can still hurt them. */
const grazingPilot = (ctx: TickCtx) => {
  if (!ctx.world.run || ctx.world.run.over) return undefined;
  const pilot = ctx.moved.find((s) => s.id === ctx.world.controlledShipId);
  return pilot && !ctx.removed.has(pilot.id) && pilot.invulnTime <= 0
    ? pilot
    : undefined;
};

type Bolt = MotionState["bullets"][number];

/** True for a bolt that is close to the hull and on its way out: one that is
 * still closing may yet hit. */
const justMissed = (pilot: Mutable<LightCycle>, bt: Bolt): boolean =>
  within(
    pilot.x,
    pilot.y,
    bt.x,
    bt.y,
    BULLET_RADIUS + hitRadius(pilot) + GRAZE_BAND,
  ) &&
  deltaX(pilot.x, bt.x) * (bt.vx - pilot.vx) +
    deltaY(pilot.y, bt.y) * (bt.vy - pilot.vy) >
    0;

/** Pay the pilot for each bolt that just missed, once a bolt. */
export const resolveGrazes = (
  ctx: TickCtx,
  motion: MotionState,
  projectiles: ProjectileState,
): void => {
  const pilot = grazingPilot(ctx);
  if (!pilot) return;
  for (const bt of motion.bullets) {
    if (bt.grazed || bt.team === pilot.colorName) continue;
    if (projectiles.removedBullets.has(bt.id) || !justMissed(pilot, bt)) {
      continue;
    }
    bt.grazed = true;
    ctx.grazes += 1;
    pilot.fuel = Math.min(pilot.maxFuel, pilot.fuel + GRAZE_FUEL);
  }
};
