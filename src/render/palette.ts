// Colours for colour-blind sight. One set serves all three kinds: every pair of
// teams, and the pilot's shots against the enemy's, stays well apart in each
// (test/palette.test.ts measures it).
//
// Only the picture changes. The world keeps its own colours, or a recorded run
// would end in another world than the one it was saved from.

import { type Rgb, TEAMS, type World } from "~/world";

/** Each stays near the name of its team. */
export const SAFE_TEAMS: Readonly<Record<string, Rgb>> = {
  cyan: [0.3, 0.45, 1.0],
  orange: [1.0, 0.6, 0.0],
  emerald: [0.6, 1.0, 0.75],
  pink: [0.9, 0.75, 1.0],
};

const byColour = new Map(
  TEAMS.map(({ name, rgb }) => [rgb.join(), SAFE_TEAMS[name]]),
);

let safe = false;
export const setSafeColours = (on: boolean): void => {
  safe = on;
};

/** `usual`, or `safer` for a pilot who asked for safe colours. */
export const either = <T>(usual: T, safer: T): T => (safe ? safer : usual);

/** A team's colour as this pilot sees it. Any other colour stays as it is. */
export const seen = (rgb: Rgb): Rgb =>
  safe ? (byColour.get(rgb.join()) ?? rgb) : rgb;

const tinted = <T extends { readonly rgb?: Rgb }>(list: {
  readonly items: readonly T[];
  readonly nextId: number;
}) => ({
  ...list,
  items: list.items.map((e) => (e.rgb ? { ...e, rgb: seen(e.rgb) } : e)),
});

/** The world in the colours that this pilot sees. */
export const inSeenColours = (world: World): World =>
  safe
    ? {
        ...world,
        ships: {
          ...world.ships,
          items: world.ships.items.map((s) => ({ ...s, color: seen(s.color) })),
        },
        bullets: tinted(world.bullets),
        missiles: tinted(world.missiles),
        mines: tinted(world.mines),
        drones: tinted(world.drones),
        bursts: tinted(world.bursts),
      }
    : world;
