// What the dead star does (stage.ts lights the elder gate). It draws in every
// ship and bends every shot, the pilot's too. What crosses its rim is gone, so
// a pilot can shelter behind it.

import { angleTo } from "~/engine/physics";
import { isMoored } from "~/world/forts";
import { clampFieldX, clampFieldY } from "~/world/math";
import {
  STAR_CORE,
  STRUCTURE_REACH,
  type Standing,
  standing,
} from "~/world/structures";
import { HIT_COOLDOWN, shipRadius } from "~/world/tuning";
import type { Bullet, LightCycle, Mutable } from "~/world/types";
import { hit, killShip, type TickCtx } from "./context";
import type { MotionState } from "./motion";

// Cells per generation at the middle, less with distance. The slowest hull
// flies at 0.51 (cruiseFor), so there is always a way out.
export const STAR_PULL = 0.45;
const STAR_BEND = 0.045; // how hard it turns a shot, falling off the same way

/** Which way the star lies, and how strong it is here: 0 at the reach, 1 at the
 * middle. */
const drawTo = (at: { x: number; y: number }, star: Standing) => {
  const dx = star.x - at.x;
  const dy = star.y - at.y;
  const d = Math.hypot(dx, dy);
  const k = Math.max(0, 1 - d / STRUCTURE_REACH.star);
  return { ux: dx / (d || 1), uy: dy / (d || 1), d, k };
};

const fall = (ctx: TickCtx, s: Mutable<LightCycle>, star: Standing): void => {
  const { ux, uy, d, k } = drawTo(s, star);
  if (k === 0) return;
  const by = Math.min(d, STAR_PULL * k * ctx.steps);
  s.x += ux * by;
  s.y += uy * by;
  if (s.id === ctx.world.controlledShipId) {
    s.x = clampFieldX(s.x, shipRadius(s.level));
    s.y = clampFieldY(s.y, shipRadius(s.level));
  }
  if (d > STAR_CORE || s.hitCooldown > 0) return;
  hit(ctx, s, 1, "melee");
  s.hitCooldown = HIT_COOLDOWN;
  if (s.hp <= 0) killShip(ctx, s);
};

/** Turn the shot but keep its speed, so it stays readable. */
const bend = (b: Mutable<Bullet>, star: Standing, steps: number): void => {
  const { ux, uy, d, k } = drawTo(b, star);
  if (k === 0) return;
  if (d < STAR_CORE) b.life = 0;
  const speed = Math.hypot(b.vx, b.vy);
  const vx = b.vx + ux * STAR_BEND * k * steps;
  const vy = b.vy + uy * STAR_BEND * k * steps;
  const now = Math.hypot(vx, vy) || 1;
  b.vx = (vx / now) * speed;
  b.vy = (vy / now) * speed;
  b.angle = angleTo([b.vx, b.vy]);
};

export const resolveStructures = (ctx: TickCtx, motion: MotionState): void => {
  const stars = standing(ctx.world).filter((s) => s.kind === "star");
  for (const star of stars) {
    for (const s of ctx.moved) {
      const fixed = isMoored(s) || s.id === ctx.world.boss?.shipId;
      if (!fixed && !ctx.removed.has(s.id)) fall(ctx, s, star);
    }
    for (const b of motion.bullets) bend(b, star, ctx.steps);
  }
};
