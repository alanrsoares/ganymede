// The Mi-Go, who picks over the dead near the end of stage 1 (docs/stages.md). It
// hangs on a dead ship of the pilot's own wing, on one side of it and then on the
// other, and tears pieces out of it: they are its shots. What it opens its wings
// for later is the last piece, and it carries that as a shield.
//
// The rule of the stage is that the dead are cover, and the wreck obeys it: it
// stops every shot, those of the Mi-Go too. To the sim it is a pair of bones
// (bones.ts), so whatever knows a bone knows it.
//
// This says where and when. The sim (tick/migo.ts), the picture and the bots all
// read it.

import { clamp01, lerp } from "~/engine/physics";
import { TIDE_GENS } from "./mini-boss";
import { MOULT_GENS } from "./tuning";
import { ARENA, type DeadShip, type StageBone, type World } from "./types";

interface Volley {
  /** Gens of the form before the first one, and from one to the next. */
  readonly first: number;
  readonly every: number;
  readonly shots: number;
  /** Radians from one shot to the next. */
  readonly step: number;
  readonly speed: number;
}
/** What it throws in each form. */
export const VOLLEYS: readonly Volley[] = [
  { first: 78, every: 104, shots: 3, step: 0.24, speed: 1.5 },
  { first: 84, every: 100, shots: 5, step: 0.22, speed: 1.5 },
];
export const TELL_GENS = 40; // that it holds up a piece before it throws

/** The ship that it picks apart. Sizes are half of its length, in cells. */
export const DEAD = {
  below: 58, // cells from the Mi-Go down to it
  aside: 38, // cells from its middle out to the Mi-Go
  whole: 30,
  bare: 18,
  throws: 7, // until it is bare
  stays: 2, // throws from one side, before it climbs to the other
} as const;

/** The piece that it carries, and how that swings. */
export const SHIELD = {
  size: 18,
  far: 60, // cells from its middle
  swing: 0.6, // radians to each side of straight down
  every: 250, // gens there and back
} as const;

/** How it flies with it: cells to each side, and gens there and back. */
export const FLIGHT = { reach: 96, every: 420 } as const;

/** Its small ones come in on both sides with every third throw. */
export const BUDS = { every: 3, most: 2 } as const;

interface Spot {
  readonly x: number;
  readonly y: number;
}

const smooth = (t: number): number => {
  const k = clamp01(t);
  return k * k * (3 - 2 * k);
};

/** How many times it has thrown by this gen of its form. */
export const thrownBy = (form: number, age: number): number => {
  const { first, every } = VOLLEYS[form];
  return age < first ? 0 : 1 + Math.floor((age - first) / every);
};

/** The side of the wreck that it hangs on. */
export const sideAt = (age: number): -1 | 1 =>
  Math.floor(thrownBy(0, age - 12) / DEAD.stays) % 2 ? -1 : 1;

/** How far it has a piece up, 0..1: at 1 it throws. */
export const windUp = (form: number, age: number): number => {
  const { first, every } = VOLLEYS[form];
  const left = age < first ? first - age : every - ((age - first) % every);
  return clamp01(1 - left / TELL_GENS);
};

/** The turn of the shield from straight down, in radians. */
const swingAt = (age: number): number =>
  Math.sin((age / SHIELD.every) * Math.PI * 2) * SHIELD.swing;

const TEAR_GENS = 12; // that the wreck takes to give way

/** The dead ship under it. A piece less is left with each throw. */
const lying = (age: number, holdY: number): DeadShip => {
  const { below, whole, bare, throws } = DEAD;
  const { first, every } = VOLLEYS[0];
  const n = thrownBy(0, age);
  const last = smooth((age - first - (n - 1) * every) / TEAR_GENS);
  const gone = n > 0 ? n - 1 + last : 0;
  return {
    x: ARENA.x0 + ARENA.w / 2,
    y: ARENA.y0 + holdY + below,
    size: lerp(whole, bare, clamp01(gone / throws)),
    up: -Math.PI / 2,
  };
};

const held = ({ x, y }: Spot, age: number): DeadShip => {
  const turn = swingAt(age);
  return {
    x: x + Math.sin(turn) * SHIELD.far,
    y: y + Math.cos(turn) * SHIELD.far,
    size: SHIELD.size,
    up: -Math.PI / 2 - turn,
  };
};

/** It falls away when nobody holds it. */
const dropped = (w: DeadShip, gens: number): DeadShip => ({
  ...w,
  y: w.y + (gens / TIDE_GENS) ** 2 * (ARENA.h + 60),
});

/** Where the wreck is, or null when there is none. It drifts in from the top as
 * the Mi-Go comes up behind it. */
export const deadShipOf = ({ boss }: Pick<World, "boss">): DeadShip | null => {
  if (boss?.mini?.skin !== "migo") return null;
  const { body, dying } = boss;
  const { kind, age = 0, holdY = 0 } = body.stagePath ?? {};
  const last = boss.dead ?? lying(0, holdY);
  if (dying !== undefined) return dropped(last, dying);
  if (body.moult !== undefined) {
    // It takes the last piece while it changes.
    const [to, t] = [held(body, 0), smooth(body.moult / MOULT_GENS)];
    return {
      x: lerp(last.x, to.x, t),
      y: lerp(last.y, to.y, t),
      size: lerp(last.size, to.size, t),
      up: last.up,
    };
  }
  if (kind === "pick") return lying(age, holdY);
  if (kind === "carry") return held(body, age);
  if (kind === "sink") return dropped(last, age);
  const above = last.y - ARENA.y0 + 60;
  return { ...last, y: last.y - (1 - smooth(age / TIDE_GENS)) * above };
};

/** Where it goes, in cells from the middle and from the top of the window. */
export const migoTarget = (
  kind: "pick" | "carry",
  age: number,
  hold: number,
): readonly [aside: number, y: number] =>
  kind === "pick"
    ? [sideAt(age) * DEAD.aside, hold]
    : [
        Math.sin((age / FLIGHT.every) * Math.PI * 2) * FLIGHT.reach,
        hold + Math.sin((age / FLIGHT.every) * Math.PI * 4) * 10,
      ];

const BEND = 4; // radius of its arc, in halves of its length

/** The wreck as two bones, thick where they meet and thin at bow and stern. */
export const deadBones = (
  world: Pick<World, "boss">,
): readonly (Omit<StageBone, "at"> & Spot)[] => {
  const dead = deadShipOf(world);
  if (!dead) return [];
  const { size, up } = dead;
  const r = size * BEND;
  const from = {
    x: dead.x - Math.cos(up) * r,
    y: dead.y - Math.sin(up) * r,
    r,
    ship: true,
  } as const;
  const half = Math.asin(1 / BEND);
  // They overlap a little: a shot on the line where they meet must hit one.
  return [half, -half].map((d) => ({
    ...from,
    root: up - d * 0.05,
    tip: up + d,
  }));
};
