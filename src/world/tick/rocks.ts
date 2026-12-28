// How a rock ends. One that drifts in a fight bursts into shards that hurt. One
// that lies in a belt, or that the eye burns, only falls to dust.

import { spawnShrapnel } from "~/world/factory";
import { finds, GAZE, shaded } from "~/world/gaze";
import {
  type Asteroid,
  BURST_EXPLOSION,
  BURST_ROCK,
  type Look,
} from "~/world/types";
import type { TickCtx } from "./context";
import type { MotionState } from "./motion";

const crumble = (ctx: TickCtx, { x, y, size }: Asteroid): void => {
  ctx.burstAt.push({
    x: Math.floor(x),
    y: Math.floor(y),
    kind: BURST_ROCK,
    reach: size * 2,
  });
};

export const shatterRock = (
  ctx: TickCtx,
  motion: MotionState,
  r: Asteroid,
): void => {
  if (r.moored) {
    crumble(ctx, r);
    return;
  }
  const [frags, seed, projId] = spawnShrapnel(ctx.seed, motion.projId, r);
  ctx.seed = seed;
  motion.projId = projId;
  ctx.burstAt.push({
    x: Math.floor(r.x),
    y: Math.floor(r.y),
    kind: BURST_EXPLOSION,
  });
  motion.shards.push(...frags);
};

/** Does this light go out in this tick? */
const goesOut = ({ t, warn }: Look, steps: number): boolean =>
  t < warn + GAZE.burn && t + steps >= warn + GAZE.burn;

/** A rock takes the light for what lies behind it, once: it falls to dust as the
 * light goes out. */
export const burnRocks = (ctx: TickCtx, motion: MotionState): void => {
  const last = (ctx.world.looks ?? []).filter((l) => goesOut(l, ctx.steps));
  if (last.length === 0) return;
  const { rocks } = motion;
  const isLit = (r: Asteroid): boolean =>
    last.some((l) => finds(l, r.x, r.size)) && !shaded(rocks, r);
  const [burnt, left] = [rocks.filter(isLit), rocks.filter((r) => !isLit(r))];
  motion.rocks = left;
  for (const r of burnt) crumble(ctx, r);
};
