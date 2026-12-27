import { goesDark, joinedBy, lastLight } from "~/world/adrift";
import { inField, within, wrapX, wrapY } from "~/world/math";
import {
  BULLET_RADIUS,
  FUEL_DRIFT_SPEED,
  goreOf,
  hitRadius,
} from "~/world/tuning";
import {
  BURST_EXPLOSION,
  BURST_IMPACT,
  type Bullet,
  type LightCycle,
  type Mutable,
} from "~/world/types";
import type { TickCtx } from "./context";
import type { MotionState } from "./motion";
import type { ProjectileState } from "./projectiles";

/** Gens in which the last shots of the salvo that beat it fly past. */
export const SPARE_GENS = 40;
/** What it keeps of its speed after each gen, and how it turns: radians a gen. */
const GLIDE = 0.97;
const TUMBLE = 0.005;

const drifted = (s: LightCycle, steps: number): Mutable<LightCycle> => {
  const speed = Math.hypot(s.vx, s.vy);
  const kept = Math.min(1, Math.max(GLIDE ** steps, FUEL_DRIFT_SPEED / speed));
  const [vx, vy] = [s.vx * kept, s.vy * kept];
  return {
    ...s,
    vx,
    vy,
    x: wrapX(s.x + vx * steps),
    y: wrapY(s.y + vy * steps),
    angle: s.angle + (s.id % 2 ? TUMBLE : -TUMBLE) * steps,
    dark: (s.dark ?? 0) + steps,
  };
};

/** A shot goes through a dark hull and wears it down on the way, so that a hull
 * is never cover for a ship that still fights. */
const wear = (ctx: TickCtx, s: Mutable<LightCycle>, bt: Bullet): void => {
  const reach = BULLET_RADIUS + (bt.traits?.girth ?? 0) + hitRadius(s);
  if (!within(s.x, s.y, bt.x, bt.y, reach)) return;
  const [dx, dy] = [bt.vx * ctx.steps, bt.vy * ctx.steps];
  s.hp -= bt.damage * Math.min(1, Math.hypot(dx, dy) / (2 * reach));
  // One spark for each shot, as it goes in.
  if (within(s.x, s.y, bt.x - dx, bt.y - dy, reach)) return;
  ctx.burstAt.push({
    x: Math.floor(bt.x),
    y: Math.floor(bt.y),
    kind: BURST_IMPACT,
    rgb: bt.rgb,
    rot: bt.angle,
    look: bt.look,
  });
};

/** What the pilot still fires at the dark hulls, and those it finishes. */
const finish = (
  ctx: TickCtx,
  hulls: readonly Mutable<LightCycle>[],
  shots: readonly Bullet[],
): void => {
  for (const s of hulls) {
    if ((s.dark ?? 0) <= SPARE_GENS) continue;
    for (const b of shots) wear(ctx, s, b);
    if (s.hp <= 0)
      ctx.burstAt.push({
        x: Math.floor(s.x),
        y: Math.floor(s.y),
        kind: BURST_EXPLOSION,
        gore: goreOf(s),
      });
  }
};

/** Drift, take the pilot's shots, and let in the ships beaten this tick. */
export const resolveAdrift = (
  ctx: TickCtx,
  { bullets }: MotionState,
  { removedBullets }: ProjectileState,
): void => {
  const { world, steps, moved, removed } = ctx;
  if (!world.adrift) return;
  const fighting = world.flip?.phase === "fight";
  const hulls = world.adrift.hulls.map((s) => drifted(s, steps));
  const mine = (b: Bullet) =>
    b.owner === world.controlledShipId && !removedBullets.has(b.id);
  if (fighting) finish(ctx, hulls, bullets.filter(mine));
  const beaten = moved.filter((s) => removed.has(s.id) && goesDark(world, s));
  for (const s of beaten) ctx.burstAt.push({ ...lastLight(s), bounty: true });
  const left = hulls.filter((s) => s.hp > 0 && inField(s.x, s.y));
  // Once the corridor has carried off the last of them, nothing is left to keep.
  if (fighting || left.length > 0)
    ctx.adrift = joinedBy(
      { ...world, adrift: { ...world.adrift, hulls: left } },
      beaten,
    );
  else ctx.adrift = undefined;
};
