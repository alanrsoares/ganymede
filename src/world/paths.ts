// The two ways each hull can grow. A pilot chooses once, in the middle of the
// campaign, and the body, the gun and the last form follow the choice.

import type { Archetype } from "./types";

export type PathId =
  | "maw"
  | "shoal"
  | "cage"
  | "storm"
  | "furnace"
  | "reef"
  | "needle"
  | "sickles";

export interface PathSpec {
  readonly hull: Archetype;
  /** Which of the two shapes in the hull's mesh it is (hull/pilot). */
  readonly side: "a" | "b";
  readonly label: string; // offer-card title
  readonly blurb: string; // offer-card subtitle: how it is flown
}

export const PATHS: Readonly<Record<PathId, PathSpec>> = {
  maw: {
    hull: "scout",
    side: "a",
    label: "The Maw",
    blurb: "Short teeth, wide mouth. Each bite mends your shield. Fly close.",
  },
  shoal: {
    hull: "scout",
    side: "b",
    label: "The Shoal",
    blurb: "Young leave your flanks and hunt alone. Stay far, and dodge.",
  },
  cage: {
    hull: "fighter",
    side: "a",
    label: "The Cage",
    blurb: "The ribs open into a wide fan. Hold the middle.",
  },
  storm: {
    hull: "fighter",
    side: "b",
    label: "The Storm",
    blurb: "Lightning jumps from what you hit. Aim into the pack.",
  },
  furnace: {
    hull: "heavy",
    side: "a",
    label: "The Furnace",
    blurb: "Slow shells that burst. Keep your distance.",
  },
  reef: {
    hull: "heavy",
    side: "b",
    label: "The Reef",
    blurb: "Guns on every side, with a short reach. Go in among them.",
  },
  needle: {
    hull: "interceptor",
    side: "a",
    label: "The Needle",
    blurb: "One shot goes through all in its way. Line them up.",
  },
  sickles: {
    hull: "interceptor",
    side: "b",
    label: "The Sickles",
    blurb: "Two blades swing out and close. Strike from the side.",
  },
};

export const PATH_IDS = Object.keys(PATHS) as readonly PathId[];

export const isPath = (id: string): id is PathId => id in PATHS;

/** The two paths of a hull, side a first. */
export const pathsOf = (hull: Archetype): readonly PathId[] =>
  PATH_IDS.filter((id) => PATHS[id].hull === hull);
