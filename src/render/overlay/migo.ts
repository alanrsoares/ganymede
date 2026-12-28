// view: what the Mi-Go has in its claws (world/migo.ts): the dead ship, or what is
// left of it, and the piece that it is about to throw.

import { clamp01, lerp } from "~/engine/physics";
import type { LightCycle, World } from "~/world";
import { DEAD, deadShipOf, thrownBy, windUp } from "~/world/migo";
import type { Tell } from "./court";
import { MAX_ROCKS, ROCK_LAYOUT } from "./frame";
import { DARK } from "./ships";

const HULL = 0.9; // of half its length: the mesh is a little longer than its size

/** The dead ship as a hull with no light of its own. It lies across the way, and
 * it loses its outer parts first. */
export const deadHull = (world: World): LightCycle | null => {
  const dead = deadShipOf(world);
  const { boss, config } = world;
  if (!dead || !boss) return null;
  const { x, y, size, up } = dead;
  const left = clamp01((size - DEAD.bare) / (DEAD.whole - DEAD.bare));
  return {
    ...boss.body,
    id: -2, // no ship of the world has this id
    skin: undefined,
    form: undefined,
    moult: undefined,
    stagePath: undefined,
    archetype: config.run?.playerArchetype ?? "fighter",
    level: 1 + Math.round(left * 3),
    bodyRadius: size * HULL,
    dark: 0,
    color: DARK,
    fuel: 0,
    hp: 1,
    maxHp: 1,
    shield: 0,
    hitFlash: 0,
    invulnTime: 0,
    x,
    y,
    vx: 0,
    vy: 0,
    lean: 0,
    angle: -up, // its length is level with the shots that it stops
  };
};

interface Throwing {
  readonly body: LightCycle;
  readonly form: number;
  readonly up: number;
}
const throwing = ({ boss }: Pick<World, "boss">): Throwing | null => {
  const { body, dying } = boss ?? {};
  const { kind, age = 0 } = body?.stagePath ?? {};
  if (!body || dying !== undefined || body.moult !== undefined) return null;
  if (kind !== "pick" && kind !== "carry") return null;
  const form = kind === "carry" ? 1 : 0;
  return { body, form, up: windUp(form, age) };
};

/** The piece comes out of the dead and up to its head. Returns how many rows
 * the buffer holds then. */
export const packPiece = (
  rows: Float32Array<ArrayBuffer>,
  count: number,
  cell: number,
  world: World,
): number => {
  const at = throwing(world);
  const dead = at && deadShipOf(world);
  if (!at || !dead || at.up === 0 || count >= MAX_ROCKS) return count;
  const { body, form, up } = at;
  const R = ROCK_LAYOUT.idx;
  const o = count * ROCK_LAYOUT.floats;
  const turn = thrownBy(form, body.stagePath?.age ?? 0) * 1.7 + up * 2;
  rows[o + R.cx] = (lerp(dead.x, body.x, up) + 0.5) * cell;
  rows[o + R.cy] = (lerp(dead.y, body.y + 14, up) + 0.5) * cell;
  rows[o + R.radius] = (3 + 4 * up) * cell;
  rows[o + R.rx] = turn;
  rows[o + R.ry] = turn * 0.7;
  rows[o + R.rz] = turn * 0.4;
  rows[o + R.stuff] = 0;
  rows.set([0.5 + up * 0.5, 0.46, 0.5], o + R.r);
  rows[o + R.damage] = up;
  return count + 1;
};

/** It draws in as it tears, and its head burns up to the throw. */
export const migoTell = (world: World): Partial<Tell> | null => {
  const at = throwing(world);
  if (!at || world.boss?.mini?.skin !== "migo") return null;
  const dead = deadShipOf(world);
  return {
    clench: 0.8,
    hold: (at.form ? 0.4 : 0.85) * at.up,
    heat: 0.4 * at.up * at.up,
    // Its arms go to what it holds.
    pulls: dead ? [{ x: dead.x, y: dead.y, reach: 70, force: 1.4 }] : [],
  };
};
