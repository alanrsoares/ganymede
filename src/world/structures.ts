// Cosmic structures of a scroll stage: things on the floor that belong to
// nobody (tick/structures.ts says what they do). The script and the scroll
// position alone fix where each one stands, so the world keeps no list of them.

import { ARENA, type StageStructure, type World } from "./types";

/** How far each kind acts, in cells. It is drawn to the same size. */
export const STRUCTURE_REACH: Record<StageStructure["kind"], number> = {
  star: 104,
};
/** The black disc of the dead star, in cells. */
export const STAR_CORE = 15;

export interface Standing {
  readonly kind: StageStructure["kind"];
  readonly x: number;
  readonly y: number;
}

/** The structures on screen now. */
export const standing = (world: World): readonly Standing[] =>
  (world.config.run?.stage?.structures ?? [])
    .map(({ kind, x, at }) => ({ kind, x, y: -at - STRUCTURE_REACH[kind] }))
    .filter(({ kind, y }) => {
      const reach = STRUCTURE_REACH[kind];
      const deep = y - world.scrollY;
      return deep > -reach && deep < ARENA.h + reach;
    });
