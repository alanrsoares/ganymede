// Cosmic structures of a scroll stage: things on the floor that belong to
// nobody (tick/structures.ts says what they do). The script and the scroll
// position alone fix where each one stands, so the world keeps no list of them.

import { ARENA, type StageStructure, type World } from "./types";

/** How far each kind acts, in cells. It is drawn to the same size. */
export const STRUCTURE_REACH: Record<StageStructure["kind"], number> = {
  star: 104,
  gate: 46,
  pulsar: 110,
};
/** The black disc of the dead star, in cells. */
export const STAR_CORE = 15;
/** The burning heart of the pulsar, in cells. Its two beams start from nothing
 * and are this far to each side at their ends. */
export const PULSAR_CORE = 9;
/** Radians its beams turn for each cell of scroll: about 12 s for a full turn. */
export const PULSAR_SPIN = (2 * Math.PI) / 288;
/** The opening of the elder gate: half its width and half its depth, in cells. */
const GATE_OPEN = [30, 12] as const;

export interface Standing {
  readonly at: number;
  readonly kind: StageStructure["kind"];
  readonly x: number;
  readonly y: number;
}

/** The structures on screen now. */
export const standing = (world: World): readonly Standing[] =>
  (world.config.run?.stage?.structures ?? [])
    .map(({ kind, x, at }) => ({ at, kind, x, y: -at - STRUCTURE_REACH[kind] }))
    .filter(({ kind, y }) => {
      const reach = STRUCTURE_REACH[kind];
      const deep = y - world.scrollY;
      return deep > -reach && deep < ARENA.h + reach;
    });

/** A gate gives its light once. */
export const isSpent = (world: World, { kind, at }: Standing): boolean =>
  kind === "gate" && world.run?.gate === at;

/** The lit gate that a ship at `(x, y)` is in, if there is one. */
export const gateAt = (
  world: World,
  { x, y }: { readonly x: number; readonly y: number },
): Standing | undefined =>
  standing(world).find(
    (s) =>
      s.kind === "gate" &&
      !isSpent(world, s) &&
      Math.abs(x - s.x) < GATE_OPEN[0] &&
      Math.abs(y - s.y) < GATE_OPEN[1],
  );

/** Which way the beams lie, clockwise from +x. The scroll alone turns them, so
 * every run meets them at the same angle. */
export const beamAngle = (world: World, { at }: Standing): number =>
  (-world.scrollY - at) * PULSAR_SPIN;

/** Cells before the boss over which a pulsar burns out. */
const BURN_OUT = 30;

/** The share of its size that a pulsar still has. A tall screen shows it for so
 * long that it would fire into the boss fight. */
export const pulsarGlow = (world: World): number => {
  const end = world.config.run?.stage?.length ?? Infinity;
  return Math.min(1, Math.max(0, (end + world.scrollY) / BURN_OUT));
};

/** Does the pulsar's heart, or one of its beams, lie on `(x, y)`? */
export const inBeam = (
  world: World,
  pulsar: Standing,
  { x, y }: { readonly x: number; readonly y: number },
): boolean => {
  const glow = pulsarGlow(world);
  if (glow === 0) return false;
  const [dx, dy] = [(x - pulsar.x) / glow, (y - pulsar.y) / glow];
  if (Math.hypot(dx, dy) < PULSAR_CORE) return true;
  const a = beamAngle(world, pulsar);
  const share =
    Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) / STRUCTURE_REACH.pulsar;
  const across = Math.abs(dy * Math.cos(a) - dx * Math.sin(a));
  return share < 1 && across < share * PULSAR_CORE;
};
