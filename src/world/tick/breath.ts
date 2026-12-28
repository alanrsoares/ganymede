// What the water does in one tick (world/breath.ts says how it moves): it carries
// the pilot, the shots and the drops. At the Door it also sends the rings, and
// the light burns a pilot who comes too near.

import { angleTo } from "~/engine/physics";
import { drift } from "~/world/belts";
import { DOOR, type Door, doorOf, drawsIn, waterOf } from "~/world/breath";
import { inView } from "~/world/field";
import { clampFieldX, within, wrapX } from "~/world/math";
import { bossSpec } from "~/world/mini-boss";
import { hitRadius, shipRadius } from "~/world/tuning";
import type { Bullet, LightCycle, Mutable, World } from "~/world/types";
import type { TickCtx } from "./context";
import { across, beats, loose, nobody, type Shot } from "./court";
import type { MotionState } from "./motion";
import { BEAM_COOLDOWN, burn } from "./structures";

type Water = NonNullable<ReturnType<typeof waterOf>>;

/** Carry a shot, and turn it to where it goes now. The angle of a bolt that
 * steers is its course, so that one keeps its own. */
const carryShot = (b: Mutable<Bullet>, water: Water, steps: number): void => {
  const { x, y } = water(b);
  if (!b.traits?.seek && !b.traits?.curl)
    b.angle = angleTo([b.vx + (x - b.x) / steps, b.vy + (y - b.y) / steps]);
  b.x = wrapX(x);
  b.y = y;
};

const carry = (
  ctx: TickCtx,
  { bullets, missiles, bubbles }: MotionState,
  pilot: Mutable<LightCycle> | undefined,
  water: Water,
): void => {
  for (const b of bullets) carryShot(b, water, ctx.steps);
  // A missile steers for itself, so its angle stays.
  for (const m of missiles) {
    const { x, y } = water(m);
    Object.assign(m, { x: wrapX(x), y });
  }
  // A drop stays where the pilot can go.
  for (const p of bubbles) {
    const { x, y } = water(p);
    Object.assign(p, { x: clampFieldX(wrapX(x), 8), y });
  }
  if (!pilot) return;
  const { x, y } = water(pilot);
  const r = shipRadius(pilot.level);
  Object.assign(pilot, inView(ctx.world, { x: wrapX(x), y }, r));
};

/** A ring from the door, with its gap over the dark lane. Every second one is
 * turned by half a step, so nobody slips through between the shots. */
const ringFrom = ({ x, y, lane }: Door, turned: boolean): Shot[] => {
  const { shots, half, core, speed } = DOOR;
  const step = (2 * (Math.PI - half)) / shots;
  return Array.from({ length: shots }, (_, i) => {
    const a = lane + half + (i + (turned ? 0.5 : 0)) * step;
    const [ux, uy] = [Math.sin(a), Math.cos(a)];
    return {
      x: x + ux * core,
      y: y + uy * core,
      vx: ux * speed,
      vy: uy * speed,
      life: across(speed),
    };
  });
};

const workDoor = (
  ctx: TickCtx,
  motion: MotionState,
  pilot: Mutable<LightCycle> | undefined,
  door: Door,
): void => {
  const { first, every, rings } = DOOR;
  const span = [door.t, door.t + ctx.steps] as const;
  const due = beats(span, first, every, rings + door.breath);
  const by = nobody(ctx, "ring");
  if (by) for (const k of due) loose(motion, ringFrom(door, k % 2 > 0), by);
  if (!pilot || door.glare === 0) return;
  if (within(pilot.x, pilot.y, door.x, door.y, door.glare + hitRadius(pilot)))
    burn(ctx, pilot, BEAM_COOLDOWN);
};

/** A boss that breathes with the water has one attack for each way. */
const bossBreathes = ({ world, moved }: TickCtx): void => {
  const phase = bossSpec(world)?.phases[world.boss?.phase ?? -1];
  const body = moved.find((s) => s.id === world.boss?.shipId);
  if (body && phase?.out)
    body.emitter = drawsIn(world) ? phase.emitter : phase.out;
};

/** `before` is the world as the last tick left it: its clocks say where this one
 * begins. */
export const resolveBreath = (
  ctx: TickCtx,
  motion: MotionState,
  before: World,
): void => {
  bossBreathes(ctx);
  if (ctx.steps <= 0) return;
  for (const r of motion.rocks) r.x = drift(r, before, ctx.steps);
  const { controlledShipId } = ctx.world;
  const pilot = ctx.moved.find(
    (s) => s.id === controlledShipId && !ctx.removed.has(s.id),
  );
  const water = waterOf(before, ctx.steps);
  if (water) carry(ctx, motion, pilot, water);
  const door = doorOf(before);
  if (door) workDoor(ctx, motion, pilot, door);
};
