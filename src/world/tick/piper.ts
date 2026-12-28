// What the Piper does in one tick (world/piper.ts says where and when): a ring
// sounds on the beat, and its dancers hop.

import { placeShip } from "~/world/factory";
import {
  beatAt,
  DANCE,
  danceAt,
  isIn,
  type Song,
  songOf,
  soundsAt,
} from "~/world/piper";
import { type LightCycle, type Mutable, TEAMS } from "~/world/types";
import { hit, killShip, type TickCtx } from "./context";

const DAMAGE = 3;

/** The beats that fell in this tick. */
const fallen = ({ form, next }: Song, age: number, steps: number): number[] => {
  const out: number[] = [];
  for (let n = next - 1; n >= 0 && beatAt(form, n) > age - steps; n--)
    out.unshift(n);
  return out;
};

const sound = (ctx: TickCtx, { from, form }: Song, beat: number): void => {
  const pilot = ctx.moved.find((s) => s.id === ctx.world.controlledShipId);
  if (!pilot || ctx.removed.has(pilot.id)) return;
  if (!isIn(from, pilot, soundsAt(form, beat))) return;
  hit(ctx, pilot, DAMAGE, "melee");
  if (pilot.hp <= 0) killShip(ctx, pilot);
};

/** All of them come on the first beat, and then one at a time. */
const bring = (
  ctx: TickCtx,
  song: Song,
  body: LightCycle,
  beat: number,
  here: readonly LightCycle[],
): void => {
  const team = TEAMS.find((t) => t.name === body.colorName);
  if (!team || beat % DANCE.every > 0) return;
  const taken = here.map((s) => s.stagePath?.slot);
  const free = Array.from({ length: DANCE.most }, (_, i) => i).filter(
    (slot) => !taken.includes(slot),
  );
  for (const slot of beat === 0 ? free : free.slice(0, 1)) {
    const { x, y } = danceAt(song, slot);
    const ship = placeShip(ctx.nextId++, x, y, 1, "scout", team);
    ctx.spawned.push({
      ...ship,
      skin: "dancer",
      stagePath: { kind: "dance", age: 0, anchorX: x, slot },
    });
  }
};

export const resolvePiper = (ctx: TickCtx): void => {
  const { boss, moved, steps } = ctx;
  if (boss?.mini?.skin !== "piper") return;
  const body = moved.find((s) => s.id === boss.shipId);
  const song = body && songOf({ boss: { ...boss, body } });
  if (!body || !song) return;
  const here = moved.filter((s) => s.stagePath?.kind === "dance");
  for (const s of here as Mutable<LightCycle>[]) {
    const { x, y, angle } = danceAt(song, s.stagePath?.slot ?? 0);
    Object.assign(s, { x, y, angle, dx: Math.sin(angle), dy: Math.cos(angle) });
  }
  for (const beat of fallen(song, body.stagePath?.age ?? 0, steps)) {
    sound(ctx, song, beat);
    bring(ctx, song, body, beat, [...here, ...ctx.spawned]);
  }
};
