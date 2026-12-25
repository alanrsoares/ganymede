// What moves a limb from outside the body: a gravity well draws it in, and the
// pilot's hull shoves it aside. For the picture only: the sim moves the body.

import { hasArenaFurniture, type LightCycle, type World } from "~/world";
import { deltaX, deltaY } from "~/world/math";
import { STRUCTURE_REACH, standing } from "~/world/structures";
import { CENTER_HORIZON, PORTAL_HORIZON, shipRadius } from "~/world/tuning";
import { CENTER_PAD, PORTALS } from "~/world/types";

export interface Pull {
  readonly x: number;
  readonly y: number;
  /** It is nothing from here on, and grows toward the middle. */
  readonly reach: number;
  /** At the middle, on the scale of HorrorPose.dragX; below 0 it shoves. */
  readonly force: number;
}

const WELL = 1.1;
const SHOVE = -5;
/** A limb gives way this far from the middle of the pilot's hull, in radii. */
const BERTH = 1.8;
/** No limb goes further than this from the middle of its body, in radii. */
const LIMB_REACH = 4;

const well = (
  { x, y }: { readonly x: number; readonly y: number },
  reach: number,
): Pull => ({ x, y, reach, force: WELL });

/** Everything in the world that moves a limb now, in cells. */
export const pullsOf = (
  world: World,
  pilot: LightCycle | undefined,
): readonly Pull[] => [
  ...standing(world)
    .filter((s) => s.kind === "star")
    .map((s) => well(s, STRUCTURE_REACH.star)),
  ...(hasArenaFurniture(world)
    ? [
        well(CENTER_PAD, CENTER_PAD.r * CENTER_HORIZON),
        ...PORTALS.map((g) => well(g, g.r * PORTAL_HORIZON)),
      ]
    : []),
  ...(pilot
    ? [
        {
          x: pilot.x,
          y: pilot.y,
          reach: shipRadius(pilot.level) * BERTH,
          force: SHOVE,
        },
      ]
    : []),
];

/** Those that a body can feel, ship-local and in its own radii. `heading` is
 * the drawn game angle, as for `horrorPose`. */
export const pullsOn = (
  pulls: readonly Pull[],
  s: LightCycle,
  heading: number,
  radius: number,
): readonly Pull[] => {
  const c = Math.cos(heading);
  const n = Math.sin(heading);
  return pulls.flatMap((p) => {
    const x = deltaX(s.x, p.x) / radius;
    const y = deltaY(s.y, p.y) / radius;
    const reach = p.reach / radius;
    if (Math.hypot(x, y) > reach + LIMB_REACH) return [];
    return [{ x: x * c - y * n, y: x * n + y * c, reach, force: p.force }];
  });
};
