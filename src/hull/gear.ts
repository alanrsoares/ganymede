// What the pilot's hull grows. Weapon levels, paths, upgrade cards, ranks and
// power-ups each drive one channel; a gear part unfolds from its root as its
// channel climbs from `from` to `to`. One mesh per class carries all of it
// (render/gpu.ts), and only the pilot flies it: the fleet keeps the plain
// recipes in catalog.ts. The parts of each hull have a file in pilot/.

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

/** 0 when every part is settled, 1 at the height of a change. A stack is whole
 * when its channel is, so the fraction is what is still growing. */
export const gearFlux = (g: Gear): number =>
  Math.max(
    ...GEAR_CHANNELS.map((c) => {
      const f = g[c] % 1;
      return 4 * f * (1 - f);
    }),
  );

/** How far a power-up draws the whole hull out, [across, along]. Mirror of
 * ship.wgsl `vsPilot`, for the plumes that must stay on their nozzles. */
export const gearStretch = (g: Gear): readonly [number, number] => [
  1 - 0.14 * g.boost - 0.28 * g.cloak + 0.08 * g.force,
  1 + 0.16 * g.boost + 0.06 * g.cloak + 0.08 * g.force,
];
