// Cosmic structures of a scroll stage: things on the floor that belong to
// nobody (tick/structures.ts says what they do). The script and the scroll
// position alone fix where each one stands, so the world keeps no list of them.

import { ARENA, type StageStructure, type World } from "./types";

/** How far each kind acts, in cells. It is drawn to the same size. */
export const STRUCTURE_REACH: Record<StageStructure["kind"], number> = {
  star: 104,
  gate: 46,
};
/** The black disc of the dead star, in cells. */
export const STAR_CORE = 15;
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
