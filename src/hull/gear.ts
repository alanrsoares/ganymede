// What the pilot's hull grows. Weapon upgrades, ranks and power-ups each drive
// one channel; a gear part unfolds from its root as its channel climbs from
// `from` to `to`. One mesh per class carries all of it (render/gpu.ts), and only
// the pilot flies it: the fleet keeps the plain recipes in catalog.ts.

import {
  HEX,
  horn,
  ORB,
  type PartDef,
  part,
  RECIPES,
  type ShipClass,
} from "./catalog";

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
] as const;
export type GearChannel = (typeof GEAR_CHANNELS)[number];
export type Gear = Readonly<Record<GearChannel, number>>;

export interface Growth {
  readonly channel: GearChannel;
  /** Channel value at which the part starts to show, and is full grown. */
  readonly from: number;
  readonly to: number;
}
export type GearPart = PartDef & { readonly gear?: Growth };

/** Where a class carries its gear, ship-local. */
interface Mounts {
  readonly size: number;
  /** Root of the innermost extra barrel. */
  readonly gun: readonly [number, number, number];
  readonly nose: number;
  readonly back: number;
  readonly sac: readonly [number, number];
  readonly shoulder: readonly [number, number];
  readonly tail: number;
}

const MOUNTS: Record<ShipClass, Mounts> = {
  scout: {
    size: 1.15,
    gun: [0.18, 0.56, -0.04],
    nose: 0.84,
    back: 0.24,
    sac: [-0.24, 0.16],
    shoulder: [0.12, 0.28],
    tail: -0.5,
  },
  fighter: {
    size: 1.2,
    gun: [0.2, 0.46, -0.04],
    nose: 0.86,
    back: 0.2,
    sac: [-0.42, 0.2],
    shoulder: [0.13, 0.16],
    tail: -0.6,
  },
  heavy: {
    size: 1.4,
    gun: [0.44, 0.6, 0],
    nose: 0.86,
    back: 0.14,
    sac: [-0.5, 0.26],
    shoulder: [0.44, 0.2],
    tail: -0.8,
  },
  interceptor: {
    size: 1.15,
    gun: [0.13, 0.4, -0.02],
    nose: 0.66,
    back: 0.08,
    sac: [-0.2, 0.12],
    shoulder: [0.1, 0.22],
    tail: -0.8,
  },
};

const RAD = Math.PI / 180;
const PAIR = { mirror: true };

/** Tag parts with the stretch of a channel that grows them. */
const on = (
  channel: GearChannel,
  from: number,
  to: number,
  parts: PartDef[],
): GearPart[] => parts.map((p) => ({ ...p, gear: { channel, from, to } }));

const guns = ({ size: s, gun, nose }: Mounts): GearPart[] => [
  // Spread: a barrel each side per stack, splayed the way the fan fires.
  ...[0, 1, 2].flatMap((i) => {
    const at = [gun[0] + i * 0.1 * s, gun[1] - i * 0.14 * s, gun[2]] as const;
    const heading = 8 + i * 14;
    const length = (0.66 - i * 0.05) * s;
    return on("spread", i, i + 1, [
      horn([...at], heading, [length, 0.17 * s, 0], "sinew", {
        ...PAIR,
        tip: "fang",
      }),
      part(
        ORB,
        [
          at[0] + Math.sin(heading * RAD) * length,
          at[1] + Math.cos(heading * RAD) * length,
          at[2],
        ],
        [0.13 * s, 0.17 * s, 0.13 * s],
        "acid",
        PAIR,
      ),
    ]);
  }),
  // Caliber: the lance thickens, then grows tusks, then takes a charge.
  ...on("power", 0, 1, [
    horn([0, nose, 0.05], 0, [0.74 * s, 0.24 * s, 0], "bone", { tip: "fang" }),
  ]),
  ...on("power", 1, 3, [
    horn(
      [0.06, nose - 0.04, 0.05],
      16,
      [0.72 * s, 0.17 * s, -30],
      "fang",
      PAIR,
    ),
  ]),
  ...on("power", 3, 5, [
    part(ORB, [0, nose + 0.3 * s, 0.12], [0.13 * s, 0.4 * s, 0.13 * s], "acid"),
  ]),
];

const organs = ({ size: s, back, sac }: Mounts): GearPart[] => [
  // Overclock: gills down the back, venting the heat.
  ...[0, 1, 2].flatMap((i) =>
    on("haste", i, i + 1, [
      part(
        ORB,
        [0.1 * s, back - i * 0.17 * s, 0.2],
        [0.06 * s, 0.15 * s, 0.07 * s],
        "acid",
        PAIR,
      ),
      horn(
        [0.1 * s, back + (0.06 - i * 0.17) * s, 0.12],
        122,
        [0.44 * s, 0.16 * s, 34],
        "sinew",
        { ...PAIR, flat: 0.5, lift: 0.12, tip: "fang" },
      ),
    ]),
  ),
  // Nova: a sac of light held in a ribcage.
  ...on("nova", 0, 1, [
    part(ORB, [0, sac[0], sac[1]], [0.3 * s, 0.34 * s, 0.28 * s], "acid"),
    ...[0, 1].map((i) =>
      horn(
        [0.05, sac[0] + (0.2 - i * 0.16) * s, sac[1]],
        92,
        [0.42 * s, 0.1 * s, 130],
        "fang",
        { ...PAIR, lift: 0.1 },
      ),
    ),
  ]),
];

const frame = ({ size: s, shoulder, tail }: Mounts): GearPart[] => [
  // Hull and plating: shell over the shoulders, plate by plate.
  ...[0, 1, 2].flatMap((i) =>
    on("armour", [0, 1, 3][i], [1, 3, 5][i], [
      horn(
        [shoulder[0], shoulder[1] - i * 0.22 * s, 0.1 - i * 0.02],
        88 + i * 18,
        [(0.66 - i * 0.05) * s, 0.46 * s, 44],
        i % 2 ? "carapace" : "bone",
        { ...PAIR, flat: 0.42 },
      ),
    ]),
  ),
  // Thrusters: tail fins, lit where they trail.
  ...[0, 1].flatMap((i) =>
    on("thrust", i * 2, i * 2 + 1 + i, [
      horn(
        [0.07 * s, tail + i * 0.18, 0],
        154 - i * 26,
        [(0.78 - i * 0.1) * s, 0.24 * s, -14],
        "bone",
        { ...PAIR, flat: 0.42, tip: "acid" },
      ),
    ]),
  ),
];

const buffs = ({ size: s, gun, nose, tail }: Mounts): GearPart[] => [
  // Boost: two long streamers and a flared nozzle.
  ...on("boost", 0, 1, [
    horn([0.06, tail, -0.02], 170, [1.15 * s, 0.17 * s, 6], "sinew", {
      ...PAIR,
      tip: "acid",
    }),
    part(HEX(0.6), [0, tail - 0.32, 0.02], [0.2 * s, 0.3 * s, 0.2 * s], "acid"),
  ]),
  // Overcharge: pincers that hold the charge between them.
  ...on("overcharge", 0, 1, [
    horn(
      [gun[0] * 0.7, nose - 0.14, 0.08],
      34,
      [0.8 * s, 0.2 * s, -64],
      "bone",
      {
        ...PAIR,
        tip: "ichor",
      },
    ),
    part(
      ORB,
      [0, nose + 0.46 * s, 0.06],
      [0.2 * s, 0.24 * s, 0.2 * s],
      "ichor",
    ),
  ]),
  // Force field: quills, everywhere at once.
  ...on(
    "force",
    0,
    1,
    [24, 52, 80, 108, 136, 162].map((h) =>
      horn(
        [Math.sin(h * RAD) * 0.16 * s, 0.02 + Math.cos(h * RAD) * 0.42, 0.06],
        h,
        [0.92 * s, 0.11 * s, 10],
        "fang",
        { ...PAIR, tip: "gleam" },
      ),
    ),
  ),
];

/** Every part the pilot of a class can ever wear, rank parts included. */
export const pilotParts = (cls: ShipClass): GearPart[] => [
  ...RECIPES[cls].flatMap((p: PartDef): GearPart[] =>
    p.minLevel ? on("rank", p.minLevel - 1, p.minLevel, [p]) : [p],
  ),
  ...guns(MOUNTS[cls]),
  ...organs(MOUNTS[cls]),
  ...frame(MOUNTS[cls]),
  ...buffs(MOUNTS[cls]),
];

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
