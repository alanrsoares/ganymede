// The eye in the wall looks for the pilot (docs/stages.md). A pale column falls
// where the pilot is, narrows, then burns whoever is still in it.
//
// The script says when it looks. The world keeps only where the pilot was then,
// so what burns (tick/structures.ts) is what the picture shows.

import { bossSpec } from "./mini-boss";
import type { Asteroid, Look, StageLook, World } from "./types";
import { ARENA } from "./types";

export const GAZE = {
  wide: 60, // cells to each side as the light falls
  half: 22, // and as it burns
  burn: 26, // gens
  fade: 14,
} as const;

/** Cells that the light lies to each side of its middle. */
export const widthOf = ({ t, warn }: Look): number =>
  GAZE.wide + (GAZE.half - GAZE.wide) * Math.min(1, t / warn);

export const isBurning = ({ t, warn }: Look): boolean =>
  t >= warn && t < warn + GAZE.burn;

/** Does the column of this look reach a ship of radius `r` at `x`? */
export const finds = (look: Look, x: number, r: number): boolean =>
  Math.abs(x - look.x) < GAZE.half + r;

/** Does a rock take the light of the eye before it comes to this place? The eye
 * is above the window, so a rock that is not in it yet throws no shadow. */
export const shaded = (
  rocks: readonly Pick<Asteroid, "x" | "y" | "size">[],
  { x, y }: { readonly x: number; readonly y: number },
): boolean =>
  rocks.some(
    (r) => r.y < y && r.y > ARENA.y0 - r.size && Math.abs(r.x - x) < r.size,
  );

type Course = readonly [looks: readonly StageLook[] | undefined, clock: number];

/** The lists of looks that the stage has, each with its own clock. */
const courses = (world: World): readonly Course[] => {
  const { config, flip, flipCursor, boss, landed = -1, scrollY } = world;
  const stage = config.run?.stage;
  const phase = bossSpec(world)?.phases[boss?.phase ?? -1];
  return [
    [stage?.looks, -scrollY],
    [stage?.landing?.looks, landed],
    [
      // A boss brings its own looks.
      boss ? undefined : stage?.flips?.[flipCursor - 1]?.looks,
      flip?.phase === "fight" ? flip.gens : -1,
    ],
    [phase?.looks, boss?.body.stagePath?.age ?? -1],
  ];
};

/** The looks that begin in this tick, on the pilot as it stands. */
const begun = (before: World, after: World): Look[] => {
  const pilot = after.ships.items.find((s) => s.id === after.controlledShipId);
  if (!pilot) return [];
  const was = courses(before);
  const [low, high] = [ARENA.x0 + GAZE.half, ARENA.x0 + ARENA.w - GAZE.half];
  const x = Math.min(high, Math.max(low, pilot.x));
  return courses(after).flatMap(([looks = [], now], i) =>
    looks
      .filter(({ at }) => at > was[i][1] && at <= now)
      .map(({ warn }) => ({ x, t: 0, warn })),
  );
};

/** The eye is shut while the lock changes or dies. */
const isShut = ({ boss, run }: World): boolean =>
  run?.over === true ||
  boss?.dying !== undefined ||
  boss?.body.moult !== undefined;

/** `before` is the world as the last tick left it, `after` is this one. */
export const gazeStep = (before: World, after: World, steps: number): World => {
  if (isShut(after)) return after;
  const looks = (before.looks ?? [])
    .map((l) => ({ ...l, t: l.t + steps }))
    .filter(({ t, warn }) => t < warn + GAZE.burn + GAZE.fade)
    .concat(begun(before, after));
  return looks.length > 0 ? { ...after, looks } : after;
};
