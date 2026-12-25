// What the dead star and the pulsar do (stage.ts lights the elder gate). The
// star draws in every ship and bends every shot, the pilot's too. What crosses
// its rim is gone, so a pilot can shelter behind it. The beams of the pulsar
// burn every ship they sweep, whichever side it is on.

import { angleTo } from "~/engine/physics";
import { isMoored } from "~/world/forts";
import { clampFieldX, clampFieldY } from "~/world/math";
import {
  inBeam,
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

// Longer than a beam takes to cross a ship at rest, so one pass is one hit.
const BEAM_COOLDOWN = 45;

const burn = (ctx: TickCtx, s: Mutable<LightCycle>, cooldown: number): void => {
  if (s.hitCooldown > 0) return;
  hit(ctx, s, 1, "melee");
  s.hitCooldown = cooldown;
  if (s.hp <= 0) killShip(ctx, s);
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
  if (d <= STAR_CORE) burn(ctx, s, HIT_COOLDOWN);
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

const touch = (ctx: TickCtx, s: Mutable<LightCycle>, at: Standing): void => {
  if (at.kind === "star") fall(ctx, s, at);
  if (at.kind === "pulsar" && inBeam(ctx.world, at, s))
    burn(ctx, s, BEAM_COOLDOWN);
};

const loose = ({ moved, removed, world }: TickCtx) =>
  moved.filter(
    (s) => !isMoored(s) && s.id !== world.boss?.shipId && !removed.has(s.id),
  );

export const resolveStructures = (ctx: TickCtx, motion: MotionState): void => {
  for (const at of standing(ctx.world)) {
    for (const s of loose(ctx)) touch(ctx, s, at);
    if (at.kind === "star")
      for (const b of motion.bullets) bend(b, at, ctx.steps);
  }
};
