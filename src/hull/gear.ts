// What the pilot's hull grows. Weapon levels, paths, upgrade cards, ranks and
// power-ups each drive one channel; a gear part unfolds from its root as its
// channel climbs from `from` to `to`. One mesh per class carries all of it
// (render/gpu.ts), and only the pilot flies it: the fleet keeps the plain
// recipes in catalog.ts. The parts of each hull have a file in pilot/.

import type { Span } from "~/render/mesh";
import type { ShipClass } from "./catalog";
import { FIGHTER } from "./pilot/fighter";
import { HEAVY } from "./pilot/heavy";
import { INTERCEPTOR } from "./pilot/interceptor";
import type { GearPart } from "./pilot/kit";
import { SCOUT } from "./pilot/scout";

/** Order matches `held` in ship.wgsl `vsPilot`. */
export const GEAR_CHANNELS = [
  "boost",
  "overcharge",
  "cloak",
  "force",
  "spread",
  "power",
  "haste",
  "nova",
  "armour",
  "thrust",
  "rank",
  "weapon",
  "pathA",
  "pathB",
  "brood",
  "shield",
  "muster",
  "drones",
] as const;
export type GearChannel = (typeof GEAR_CHANNELS)[number];
export type Gear = Readonly<Record<GearChannel, number>>;

const PARTS: Readonly<Record<ShipClass, readonly GearPart[]>> = {
  scout: SCOUT,
  fighter: FIGHTER,
  heavy: HEAVY,
  interceptor: INTERCEPTOR,
};

/** Every part the pilot of a class can ever wear, in any form. */
export const pilotParts = (cls: ShipClass): readonly GearPart[] => PARTS[cls];

/** If any of a part shows now. Mirror of the growth in ship.wgsl `vsPilot`. */
const shows = ({ gear, worn }: GearPart, held: Gear): boolean => {
  if (gear) {
    const { channel, from, until } = gear;
    if (held[channel] <= from) return false;
    if (until !== undefined && held[channel] >= until) return false;
  }
  const { pathA: a, pathB: b } = held;
  const share = { stock: 1 - a - b, a, b };
  return !worn || worn.some((by) => share[by] > 0);
};

/** What to draw of a pilot's mesh, out of the spans of its parts. Most of what
 * a hull can grow is not there at any one time. */
export const shownSpans = (
  cls: ShipClass,
  spans: readonly Span[],
  held: Gear,
): readonly Span[] => {
  const shown: [number, number][] = [];
  pilotParts(cls).forEach((part, i) => {
    if (!shows(part, held)) return;
    const [first, count] = spans[i];
    const last = shown.at(-1);
    if (last && last[0] + last[1] === first) last[1] += count;
    else shown.push([first, count]);
  });
  return shown;
};

/** 0 when every part is settled, 1 at the height of a change. A stack is whole
 * when its channel is, so the fraction is what is still growing. The shield
 * comes and goes all the time, and only its own plates light up for that. */
export const gearFlux = (g: Gear): number =>
  Math.max(
    ...GEAR_CHANNELS.filter((c) => c !== "shield").map((c) => {
      const f = g[c] % 1;
      return 4 * f * (1 - f);
    }),
  );

/** How far a power-up draws the whole hull out, [across, along]. Mirror of
 * ship.wgsl `vsPilot`, for the plumes that must stay on their nozzles. */
export const gearStretch = (g: Gear): readonly [number, number] => [
  1 - 0.14 * g.boost - 0.28 * g.cloak + 0.08 * (g.force + g.drones),
  1 + 0.16 * g.boost + 0.06 * g.cloak + 0.08 * (g.force + g.muster),
];
