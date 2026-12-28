// view: what Father Dagon does (world/dagon.ts): the places where his ice comes
// down, the ice itself, and the row that he swims next.

import { clamp01, lerp } from "~/engine/physics";
import { SHAPE, SIGN } from "~/render/sprites";
import { ARENA, type LightCycle, type World } from "~/world";
import { fallen, lapOf, SWIM, THROW, windUp } from "~/world/dagon";
import { hitRadius } from "~/world/tuning";
import type { Tell } from "./court";
import { wardSize } from "./field";
import { MAX_ROCKS, ROCK_LAYOUT } from "./frame";
import { BELT_ROCK } from "./hazards";
import type { PushFn, Rgba } from "./push";

const DANGER: Rgba = [1, 0.3, 0.12, 1]; // as a shadow on the steps of the court
const SHOWN_GENS = 22; // for the row to come up

/** How much of the row shows, until he leaves it. */
const shownOf = (gens: number): number =>
  clamp01((gens + SWIM.out - SWIM.set) / SHOWN_GENS) *
  clamp01((SWIM.up - gens) / SHOWN_GENS);

const drawRow = (push: PushFn, cell: number, world: World, still: boolean) => {
  const lap = lapOf(world);
  const lit = lap && shownOf(lap.gens);
  if (!lap || !lit) return;
  push(
    (ARENA.x0 + ARENA.w / 2) * cell,
    (lap.y + 0.5) * cell,
    wardSize(ARENA.w / 2, cell),
    wardSize(SWIM.reach, cell),
    lap.way > 0 ? 0 : Math.PI, // the water runs along its own +x
    SHAPE.sign,
    DANGER,
    SIGN.row + 0.499 * lit + (still ? 0.5 : 0),
  );
};

/** On the floor, under all that flies. */
export const drawDagon = (
  push: PushFn,
  cell: number,
  world: World,
  still: boolean,
): void => {
  drawRow(push, cell, world, still);
  const size = wardSize(THROW.reach / 0.945, cell); // its ring is the reach
  for (const f of world.boss?.falls ?? [])
    push(
      (f.x + 0.5) * cell,
      (f.y + 0.5) * cell,
      size,
      size,
      0,
      SHAPE.sign,
      DANGER,
      SIGN.shadow + Math.min(0.999, 0.35 + 0.65 * fallen(f)),
    );
};

/** Where the open hand of the first form is, in hit radii from his middle. */
const HAND = [-3, 0.9] as const;

const handOf = (body: LightCycle) => ({
  x: body.x + HAND[0] * hitRadius(body),
  y: body.y + HAND[1] * hitRadius(body),
});

const ICE = BELT_ROCK.trench;
const BLOCK = 0.62; // its size, as a share of its reach

/** The ice in the air. It is large while it is high over the floor, and it comes
 * down on its mark. Returns how many rows the buffer holds then. */
export const packIce = (
  rows: Float32Array<ArrayBuffer>,
  count: number,
  cell: number,
  world: World,
): number => {
  const { boss } = world;
  const R = ROCK_LAYOUT.idx;
  const falls = (boss?.falls ?? []).slice(0, MAX_ROCKS - count);
  falls.forEach((f, i) => {
    const t = fallen(f);
    const from = handOf(boss?.body as LightCycle);
    const high = 0.55 + 0.45 * t + 0.9 * Math.sin(Math.PI * t);
    const o = (count + i) * ROCK_LAYOUT.floats;
    rows[o + R.cx] = (lerp(from.x, f.x, t) + 0.5) * cell;
    rows[o + R.cy] = (lerp(from.y, f.y, t) + 0.5) * cell;
    rows[o + R.radius] = THROW.reach * BLOCK * high * cell;
    rows[o + R.rx] = f.left * 0.05 + f.x;
    rows[o + R.ry] = f.left * 0.035;
    rows[o + R.rz] = f.left * 0.02;
    rows[o + R.stuff] = ICE.stuff;
    rows.set(ICE.rgb, o + R.r);
    rows[o + R.damage] = 0;
  });
  return count + falls.length;
};

/** His arm goes back before he throws, and all of him with it. */
export const dagonTell = ({ boss }: World): Partial<Tell> | null => {
  const { stagePath, moult } = boss?.body ?? {};
  if (!boss?.falls || stagePath?.kind !== "cling" || moult !== undefined)
    return null;
  const back = windUp(stagePath.age);
  const { x, y } = handOf(boss.body);
  return {
    clench: 0.8,
    hold: back,
    heat: 0.22 * back,
    pulls: [{ x: x - 20, y: y - 50, reach: 130, force: 1.8 * back }],
  };
};
