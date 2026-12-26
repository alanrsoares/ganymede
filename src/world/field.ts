// The single writer of ARENA. Every other module reads the field; only this
// one rewrites it, so "where did the playfield change?" has one answer.
//
// The field is a derived cache: `syncField` runs at the top of every tick and
// recomputes it from the World. Two topologies exist:
//
//   all-range — origin 0,0, both axes toroidal, extent from the canvas aspect.
//               Autobattle and arcade. This is the game as it has always been.
//   scroll    — a fixed-width window sliding along a tall stage: origin at the
//               live scroll position, both axes open. Nothing wraps, so a ship
//               flying forward keeps flying forward.
//
// The flip beat (#31) halts the scroll and turns both wrap flags back on. That
// makes the field 480x270 at origin (0, scrollY) with both axes toroidal —
// which is exactly today's arena, one stage-length up the y axis. No entity
// coordinate moves across the flip; only these six numbers change.
//
// A tall screen gets a taller stage window, so the pilot can fall back to the
// bottom of it. It shows only part of the width, so the flip's arena stands on
// its side there: the corridor's walls close in as it brakes, and all of the
// torus is on screen. They close in for a boss as well, and at the Door of the
// trench (breath.ts), whose light and rings fill the window.

import { clampFieldX, clampFieldY } from "./math";
import { landingFactor, SCROLL_FIELD_W, scrollFactor } from "./scroll";
import { COCKPIT_SHARE } from "./tuning";
import {
  ARENA,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  type MatchConfig,
  type World,
} from "./types";

/** Everything `syncField` reads. Narrow so a world under construction — one
 * that has a config but no entities yet — can derive the field it rolls its
 * scenery onto (see init.ts). */
export type FieldInputs = Pick<World, "config" | "scrollY" | "flip" | "landed">;

// Requested extent, set by the resize edge. Kept apart from ARENA itself so a
// resize can never leave the field half-written mid-tick, and so a scroll stage
// can ignore it (its width is fixed; see SCROLL_FIELD_W).

/** The window of a scroll stage, in cells: the width that shows, and the height
 * that is played. */
export interface StageWindow {
  readonly w: number;
  readonly h: number;
}
const WHOLE: StageWindow = { w: SCROLL_FIELD_W, h: DEFAULT_GRID_H };

export interface GridBounds {
  readonly w: number;
  readonly h: number;
  /** For a scroll stage, whose field ignores the other two. */
  readonly window: StageWindow;
}
let bounds: GridBounds = {
  w: DEFAULT_GRID_W,
  h: DEFAULT_GRID_H,
  window: WHOLE,
};
/** The screen's part in the sim, so a replay has to know it. */
export const gridBounds = (): GridBounds => bounds;

const allRange = () => {
  ARENA.x0 = 0;
  ARENA.y0 = 0;
  ARENA.w = bounds.w;
  ARENA.h = bounds.h;
  ARENA.seen = bounds.w;
  ARENA.wrapX = true;
  ARENA.wrapY = true;
};

/**
 * Recompute the field for this tick. Reads the format for which topology is in
 * play and the live scroll position for where the window sits — nothing else,
 * so the field is a pure function of the World and a replay reproduces it.
 */
export const syncField = (world: FieldInputs): void => {
  if (world.config.format !== "scroll") {
    allRange();
    return;
  }
  // The window is the field: everything outside it is culled, which is what
  // kills the scroll wake behind the camera and the exits off the sides.
  const { window } = bounds;
  ARENA.seen = window.w;
  ARENA.w = window.w + (SCROLL_FIELD_W - window.w) * openness(world);
  ARENA.x0 = (SCROLL_FIELD_W - ARENA.w) / 2;
  ARENA.y0 = world.scrollY;
  ARENA.h = window.h;
  // The flip beat: the arena closes back into a torus in place. Only while the
  // beat is actually being fought — the phases either side of it are the
  // corridor braking and winding back up, and a moving window with the wraps on
  // would fold ships across edges that are still sliding.
  ARENA.wrapX = inArena(world);
  ARENA.wrapY = inArena(world);
};

/** Cells before a boss over which a tall window's walls close in. */
const CLOSE_IN = 60;

/** 1 in the open corridor, 0 where the walls stand at the arena's width. */
const openness = (world: FieldInputs): number => {
  const script = world.config.run?.stage;
  const toBoss = script?.boss ? (script.length ?? 0) + world.scrollY : CLOSE_IN;
  return (
    scrollFactor(world.flip ?? null) *
    (script?.breath === undefined ? 1 : landingFactor(world)) *
    Math.min(1, Math.max(0, toBoss / CLOSE_IN))
  );
};

/** True while the flip's torus is up: the fight phase, and nothing either side. */
const inArena = (world: { flip?: World["flip"] }): boolean =>
  world.flip?.phase === "fight";

/**
 * The y of the line above the cockpit, where a stage ends for the pilot. It
 * sinks away as the corridor brakes, because a field that wraps has no floor.
 */
export const cockpitLine = (world: Pick<World, "flip">): number =>
  ARENA.wrapY
    ? Number.POSITIVE_INFINITY
    : ARENA.y0 + ARENA.h * (1 - COCKPIT_SHARE * scrollFactor(world.flip));

/** The place nearest `at` where a pilot of radius `r` is in full view. */
export const inView = (
  world: Pick<World, "flip">,
  at: { readonly x: number; readonly y: number },
  r: number,
): { x: number; y: number } => ({
  x: clampFieldX(at.x, r),
  y: Math.min(clampFieldY(at.y, r), cockpitLine(world) - r),
});

/**
 * True while the arena's ring of furniture — team bases, the centre pad,
 * portals, heal pads — is drawn and collided with. The ring is centred on the
 * field, so during the flip beat it is centred on the window: act two is fought
 * around the same eight bodies the all-range game has always had. A scrolling
 * corridor has none of them — it flies past where they would be.
 */
export const hasArenaFurniture = (world: FurnitureInputs): boolean =>
  world.config.format !== "scroll" || inArena(world);

type FurnitureInputs = {
  config: { format: MatchConfig["format"] };
  flip?: World["flip"];
};

/**
 * True while the base raid — docking at home, the centre-pad cash-in, shooting
 * at enemy bases, and the AI's trek home — is a thing the world plays.
 *
 * The flip beat keeps the ring as *terrain* but never as an objective: a
 * thirty-second brawl with a raid economy bolted on is two games at once, and
 * the raid is the one that doesn't belong in a stage. So the bases are there to
 * fly around and be blocked by, and nothing scores off them.
 */
export const hasBaseObjective = (world: {
  config: { format: MatchConfig["format"] };
}): boolean => world.config.format !== "scroll";

/** Re-derive the field extent from the canvas aspect (the resize edge). */
export const setGridBounds = (
  w: number,
  h: number,
  window: StageWindow = WHOLE,
): void => {
  bounds = { w, h, window };
  allRange();
};
