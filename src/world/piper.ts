// The Piper of Azathoth, who plays in the aisle of the court (docs/stages.md).
// The floor round it is rings, and each beat sounds one ring of every three. A
// ring hurts only on its beat, so a pilot steps out of it before that. Light is
// safe here as in all of the court: the ring that sounds next is the dark one.
// When the flute breaks, the beat is faster and uneven, and it runs out and in.
//
// This says where and when, by the clock of the sim. The sim (tick/piper.ts), the
// picture, the flute and the bots all read it.

import { clamp01 } from "~/engine/physics";
import { ARENA, type World } from "./types";

interface Tune {
  /** Gens of the form before the first beat, and then from beat to beat. */
  readonly first: number;
  readonly gaps: readonly number[];
  /** The ring of each three that sounds, beat by beat. */
  readonly rings: readonly number[];
}
/** Two beats in a row are never the same ring, so there is always a way out. */
export const TUNES: readonly Tune[] = [
  { first: 72, gaps: [50], rings: [0, 1, 2] },
  {
    first: 84,
    gaps: [40, 40, 32, 48],
    rings: [0, 1, 2, 0, 1, 2, 1, 0, 2, 1, 0, 2],
  },
];

/** The rings, in cells: the first begins `from` the middle of the Piper. */
export const RING = { from: 30, wide: 30, most: 14, slack: 3 } as const;

/** The dancers: how many, how far out, and how much of a turn on each beat. */
export const DANCE = {
  most: 4,
  far: 50,
  turn: Math.PI / 4,
  hop: 14, // gens of a step
  every: 2, // beats from one new dancer to the next
} as const;

interface Spot {
  readonly x: number;
  readonly y: number;
}

/** The gen of the form at which beat `n` falls. */
export const beatAt = (form: number, n: number): number => {
  const { first, gaps } = TUNES[form];
  const whole = gaps.reduce((sum, g) => sum + g, 0);
  const rest = gaps.slice(0, n % gaps.length).reduce((sum, g) => sum + g, 0);
  return first + Math.floor(n / gaps.length) * whole + rest;
};

/** How many beats have fallen by this gen: the number of the next one. */
export const beatsBy = (form: number, age: number): number => {
  let n = 0;
  while (beatAt(form, n) <= age) n++;
  return n;
};

export const soundsAt = (form: number, n: number): number => {
  const { rings } = TUNES[form];
  return rings[n % rings.length];
};

/** Which ring a place is in, or -1 at the feet of the Piper. */
export const ringOf = (from: Spot, { x, y }: Spot): number =>
  Math.max(
    -1,
    Math.floor((Math.hypot(x - from.x, y - from.y) - RING.from) / RING.wide),
  );

/** Does a beat of this ring reach the place? A little of each edge is safe. */
export const isIn = (from: Spot, at: Spot, sounds: number): boolean => {
  const ring = ringOf(from, at);
  if (ring < 0 || ring % 3 !== sounds) return false;
  const deep =
    Math.hypot(at.x - from.x, at.y - from.y) - RING.from - ring * RING.wide;
  return deep > RING.slack && deep < RING.wide - RING.slack;
};

/** The dancers go round with the tune, and back when it runs back. */
export const turnOf = (form: number, n: number): number => {
  const { rings } = TUNES[form];
  if (rings.length === 3) return n;
  const k = n % rings.length;
  return Math.min(k, rings.length - k);
};

export interface Song {
  /** The middle of the rings. It does not move with the body. */
  readonly from: Spot;
  readonly form: number;
  /** The beat that comes next. */
  readonly next: number;
  /** The way to it from the last one, 0..1, and gens since that one. */
  readonly come: number;
  readonly since: number;
}

/** What it plays now, or null while nothing sounds. */
export const songOf = ({ boss }: Pick<World, "boss">): Song | null => {
  const { stagePath, form = 0, moult } = boss?.body ?? {};
  if (boss?.mini?.skin !== "piper" || boss.dying !== undefined) return null;
  if (stagePath?.kind !== "play" || moult !== undefined) return null;
  const { age } = stagePath;
  const next = beatsBy(form, age);
  const last = next > 0 ? beatAt(form, next - 1) : 0;
  return {
    from: { x: ARENA.x0 + ARENA.w / 2, y: ARENA.y0 + (stagePath.holdY ?? 0) },
    form,
    next,
    come: clamp01((age - last) / (beatAt(form, next) - last)),
    since: next > 0 ? age - last : Number.POSITIVE_INFINITY,
  };
};

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Where dancer `slot` stands: it hops on the beat, and rests until the next. */
export const danceAt = ({ from, form, next, since }: Song, slot: number) => {
  const [was, is] = [turnOf(form, Math.max(0, next - 1)), turnOf(form, next)];
  const step = next > 0 ? smooth(clamp01(since / DANCE.hop)) : 0;
  const turn = (was + (is - was) * step) * DANCE.turn;
  const a = (slot * 2 * Math.PI) / DANCE.most + turn;
  return {
    x: from.x + Math.sin(a) * DANCE.far,
    y: from.y + Math.cos(a) * DANCE.far,
    angle: a,
  };
};
