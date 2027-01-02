// What the four pilot hulls beside this file are built with: the tags that make
// a part grow or retire, and the gear that every hull can carry. A hull that
// grows a card or a power-up in its own way lists its own parts for it instead.

import {
  alongHorn,
  HEX,
  horn,
  ORB,
  type PartDef,
  part,
  RECIPES,
  type ShipClass,
  type V3,
} from "../catalog";
import type { GearChannel } from "../gear";
import type { Axis } from "../lsystem";

export interface Growth {
  readonly channel: GearChannel;
  /** Channel value at which the part starts to show, and is full grown. */
  readonly from: number;
  readonly to: number;
  /** Value at which it is gone again. Unset, it stays. */
  readonly until?: number;
}
/** The hull before its path is chosen, then on the first path, or the second. */
export type Wearer = "stock" | "a" | "b";
export type GearPart = PartDef & {
  readonly gear?: Growth;
  /** Unset, every form of the hull wears it. */
  readonly worn?: readonly Wearer[];
  /** What a twig bends with: the root of its beam, and how far along the beam
   * it leaves (0..1). Without it, a part turns about its own root. */
  readonly rides?: { readonly root: V3; readonly from: number };
};

/** Where a class carries its gear, ship-local. */
export interface Mounts {
  readonly size: number;
  /** Root of the innermost extra barrel. */
  readonly gun: readonly [number, number, number];
  readonly nose: number;
  readonly back: number;
  readonly sac: readonly [number, number];
  readonly shoulder: readonly [number, number];
  readonly tail: number;
}

const RAD = Math.PI / 180;
export const PAIR = { mirror: true };

/** Tag parts with the stretch of a channel that grows them. */
export const on = (
  channel: GearChannel,
  from: number,
  to: number,
  parts: readonly PartDef[],
  until?: number,
): GearPart[] =>
  parts.map((p) => ({ ...p, gear: { channel, from, to, until } }));

/** Parts that come with a weapon level, and leave with a later one. */
export const weapon = (
  level: number,
  parts: readonly PartDef[],
  until?: number,
): GearPart[] => on("weapon", level - 1, level, parts, until);

/** Parts for some forms of the hull only. Put it round `weapon` or `on`. */
export const worn = (
  by: readonly Wearer[],
  parts: readonly GearPart[],
): GearPart[] => parts.map((p) => ({ ...p, worn: by }));

/** The recipe of the fleet, which the pilot starts from. `keep` names, by place
 * in the recipe, who still wears a part when not every form does. Both paths
 * must keep the nozzles: ENGINES in catalog.ts lights a flame on each. */
export const recipe = (
  cls: ShipClass,
  keep: Readonly<Record<number, readonly Wearer[]>>,
): GearPart[] =>
  RECIPES[cls].flatMap((p: PartDef, i) => {
    const parts = p.minLevel
      ? on("rank", p.minLevel - 1, p.minLevel, [p])
      : [p];
    return keep[i] ? worn(keep[i], parts) : parts;
  });

/** A horn that branches as `axis` says. It comes at weapon level `level`, and
 * each fork deeper comes one level later. All of it bends about the one root, so
 * that it holds together when a power-up moves it. */
export const branching = (
  root: V3,
  heading: number,
  shape: V3,
  axis: Axis,
  level: number,
): GearPart[] => {
  const grow = (
    at: V3,
    way: number,
    [length, width, curl]: V3,
    { twigs, steps }: Axis,
    depth: number,
    from: number,
  ): GearPart[] => {
    const beam: GearPart = {
      ...horn(at, way, [length, width, curl], "bone", {
        ...PAIR,
        tip: "gleam",
      }),
      ...(depth ? { rides: { root, from } } : {}),
    };
    return [
      // A path is chosen at level 2, so what comes by then is always there.
      ...(level + depth > 2 ? weapon(level + depth, [beam]) : [beam]),
      ...twigs.flatMap(({ at: s, axis: twig }) =>
        grow(
          alongHorn(at, way, [length, width, curl], s),
          way + curl * s ** 1.35 + twig.lean * 50,
          [
            (length / steps) * twig.steps * 0.72,
            width * (1 - s * 0.45),
            -curl * 0.3, // a tine bends back to stand beside its beam
          ],
          twig,
          depth + 1,
          from + (1 - from) * s,
        ),
      ),
    ];
  };
  return grow(root, heading, shape, axis, 0, 0);
};

export const guns = ({ size: s, gun, nose }: Mounts): GearPart[] => [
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

export const organs = ({ size: s, back, sac }: Mounts): GearPart[] => [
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

/** What answers to a shield, a muster and an escort of drones. */
const watch = ({ size: s, nose, shoulder }: Mounts): GearPart[] => [
  // Shield: lit scales down the flanks, a pair for each third of it.
  ...[0, 1, 2].flatMap((i) =>
    on("shield", i, i + 1, [
      horn(
        [shoulder[0], shoulder[1] + (0.08 - i * 0.28) * s, -0.06],
        104 + i * 18,
        [(0.8 + i * 0.12) * s, 0.42 * s, 44],
        "carapace",
        { ...PAIR, flat: 0.4, tip: "gleam" },
      ),
    ]),
  ),
  // Muster: two tall horns that call.
  ...on("muster", 0, 1, [
    horn([0.1 * s, nose - 0.1, -0.04], 6, [1.1 * s, 0.17 * s, 74], "bone", {
      ...PAIR,
      tip: "acid",
    }),
  ]),
  // Drones: hooks that hold the ring open for them.
  ...on(
    "drones",
    0,
    1,
    [58, 116, 168].map((h) =>
      horn(
        [Math.sin(h * RAD) * 0.2, Math.cos(h * RAD) * 0.3, -0.1],
        h,
        [1.2 * s, 0.17 * s, h > 90 ? 70 : -70],
        "sinew",
        { ...PAIR, tip: "acid" },
      ),
    ),
  ),
];

export const frame = (m: Mounts): GearPart[] => {
  const { size: s, shoulder, tail } = m;
  return [
    ...watch(m),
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
};

export const buffs = ({ size: s, gun, nose, tail }: Mounts): GearPart[] => [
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

/** Brood: the sacs that the young hatch from. */
export const sacs = ({ size: s, tail }: Mounts): GearPart[] =>
  [0, 1, 2].flatMap((i) =>
    on("brood", i, i + 1, [
      part(
        ORB,
        [(0.16 + i * 0.09) * s, tail + (0.3 - i * 0.2) * s, 0.1],
        [0.15 * s, 0.2 * s, 0.15 * s],
        "sinew",
        PAIR,
      ),
      part(
        ORB,
        [(0.16 + i * 0.09) * s, tail + (0.36 - i * 0.2) * s, 0.17],
        [0.07 * s, 0.09 * s, 0.07 * s],
        "acid",
        PAIR,
      ),
    ]),
  );

/** All the gear above. */
export const gear = (m: Mounts): GearPart[] => [
  ...guns(m),
  ...organs(m),
  ...frame(m),
  ...buffs(m),
  ...sacs(m),
];
