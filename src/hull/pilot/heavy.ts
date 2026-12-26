// The Leviathan as the pilot flies it: a shell with fire in its seams that sets
// up more and more guns. Then The Furnace, split open round one great mouth of
// fire, or The Reef, a round shell with a gun on every side and its eye in the
// middle.

import {
  HEX,
  horn,
  ORB,
  type PaletteKey,
  type PartDef,
  part,
  type V3,
} from "../catalog";
import {
  frame,
  type GearPart,
  guns,
  type Mounts,
  on,
  organs,
  PAIR,
  recipe,
  sacs,
  weapon,
  worn,
} from "./kit";

const MOUNTS: Mounts = {
  size: 1.4,
  gun: [0.44, 0.6, 0],
  nose: 0.86,
  back: 0.14,
  sac: [-0.5, 0.26],
  shoulder: [0.44, 0.2],
  tail: -0.8,
};

const RAD = Math.PI / 180;

/** A gun pod slung on the flank, for a barrel level with the brow. */
const pod = (x: number, y: number): PartDef[] => [
  part(ORB, [x, y, 0], [0.36, 0.92, 0.4], "carapace", PAIR),
  part(ORB, [x, y + 0.36, 0.06], [0.3, 0.3, 0.34], "bone", PAIR),
];
const barrel = (
  x: number,
  y: number,
  long: number,
  wide: number,
): PartDef[] => [
  part(HEX(0.86), [x, y + long / 2, 0], [wide, long, wide], "sinew", PAIR),
  part(
    ORB,
    [x, y + long, 0],
    [wide * 1.6, wide * 1.2, wide * 1.6],
    "bone",
    PAIR,
  ),
];

/** A pipe of fire that points along `heading`, and leans toward the viewer by
 * `lean` degrees so that its mouth shows. */
const pipe = (
  at: V3,
  heading: number,
  [wide, long, lean]: V3,
  {
    taper,
    skin,
    mirror = true,
  }: { taper: number; skin: "sinew" | "carapace"; mirror?: boolean },
): PartDef[] => {
  const extra = { mirror, rot: [lean, 0, -heading] as V3 };
  const flat = Math.cos(lean * RAD);
  const up = (d: number): V3 => [
    at[0] + Math.sin(heading * RAD) * flat * d,
    at[1] + Math.cos(heading * RAD) * flat * d,
    at[2] + Math.sin(lean * RAD) * d,
  ];
  const mouth = wide * taper;
  const disc = (d: number, share: number, thick: number, color: PaletteKey) =>
    part(
      ORB,
      up(d),
      [mouth * share, mouth * thick, mouth * share],
      color,
      extra,
    );
  return [
    part(HEX(taper), up(long / 2), [wide, long, wide], skin, extra),
    disc(long, 1.26, 0.44, "bone"),
    disc(long + mouth * 0.16, 0.92, 0.3, "ember"),
  ];
};
const MORTAR = { taper: 1.2, skin: "sinew" } as const;
/** Like a small volcano. */
const VENT = { taper: 0.62, skin: "carapace" } as const;

/** A seam between two domes, with the furnace behind it. */
const seam = (y: number, z: number, long: number): PartDef =>
  horn([0, y, z], 102, [long, 0.08, -50], "ember", { ...PAIR, lift: -0.16 });

/** Something on the rim of The Reef, `r` out from the middle at `heading`. */
const rim = (heading: number, r: number, z = 0): V3 => [
  Math.sin(heading * RAD) * r,
  Math.cos(heading * RAD) * r - 0.04,
  z,
];
/** A gun of The Reef, with a barnacle for a root. None stands near 130
 * degrees, where the outer engines are. */
const stub = (heading: number): PartDef[] => {
  const extra = {
    mirror: heading > 0,
    rot: [0, 0, -heading] as V3,
  };
  return [
    part(ORB, rim(heading, 0.82, 0.06), [0.36, 0.34, 0.36], "bone", extra),
    part(HEX(1.2), rim(heading, 1.06, 0.04), [0.19, 0.5, 0.19], "sinew", extra),
    part(ORB, rim(heading, 1.3, 0.04), [0.2, 0.12, 0.2], "acid", extra),
  ];
};

const quill = (h: number): PartDef =>
  horn(rim(h, 0.7, 0), h, [0.92, 0.26, 16], "membrane", {
    ...PAIR,
    tip: "fang",
  });

/** Gear made for a flat back, lifted clear of these domes. */
const proud = (parts: readonly GearPart[]): GearPart[] =>
  parts.map((p) => ({ ...p, pos: [p.pos[0], p.pos[1], p.pos[2] + 0.14] }));

/** What the body does with each power-up it holds. */
const buffs: readonly GearPart[] = [
  // Boost: a moth at full stoop. Two great elytra fold back past the flames.
  ...on("boost", 0, 1, [
    horn([0.36, 0.44, 0.14], 158, [2.2, 0.96, 30], "carapace", {
      ...PAIR,
      flat: 0.3,
      tip: "acid",
    }),
  ]),
  // Overcharge: a crab's pincers, with the charge between them.
  ...on("overcharge", 0, 1, [
    horn([0.6, 0.2, 0.12], 64, [2.2, 0.56, -146], "bone", {
      ...PAIR,
      tip: "ember",
    }),
    part(ORB, [0, 1.56, 0.08], [0.36, 0.42, 0.36], "ember"),
  ]),
  // Cloak: it draws into one smooth shell.
  ...on("cloak", 0, 1, [part(ORB, [0, 0, 0.02], [2, 2.3, 0.6], "carapace")]),
  // Force field: plates of shell stand off and make a wall.
  ...on(
    "force",
    0,
    1,
    [15, 45, 75, 105, 135, 165].map((h) =>
      part(ORB, rim(h, 1.55), [0.66, 0.2, 0.44], h % 2 ? "bone" : "carapace", {
        ...PAIR,
        rot: [0, 0, -h],
      }),
    ),
  ),
];

export const HEAVY: readonly GearPart[] = [
  // 0-3 domes, 4 jaw, 5-6 tusks, 7-8 eye, 9 stub wings, 10-12 flank guns,
  // 13 rear fins, 14-15 engines, 16-18 back spines, 19 shoulder horns, 20 rear nozzle.
  ...recipe("heavy", {
    1: ["stock"],
    2: ["stock"],
    3: ["stock", "a"],
    4: ["stock"],
    5: ["stock"],
    6: ["stock"],
    7: ["stock", "a"],
    8: ["stock", "a"],
    9: ["stock"],
    10: ["stock"],
    11: ["stock"],
    12: ["stock"],
    13: ["stock", "a"],
    16: ["stock"],
    17: ["stock"],
    18: ["stock"],
    19: ["stock"],
  }),
  ...guns(MOUNTS),
  ...proud([...organs(MOUNTS), ...sacs(MOUNTS)]),
  ...frame(MOUNTS),
  ...buffs,

  ...worn(
    ["stock"],
    [
      // The furnace shows through the seams between the domes.
      seam(0.16, 0.31, 0.62),
      seam(-0.2, 0.3, 0.6),
      seam(-0.56, 0.22, 0.36),
      ...weapon(2, barrel(0.72, 0.6, 0.6, 0.22)),
      ...weapon(3, [...pod(1.12, -0.02), ...barrel(1.12, 0.4, 0.56, 0.2)]),
      ...weapon(4, [
        horn([1.2, 0.1, 0], 60, [0.6, 0.3, -50], "fang", PAIR),
        horn([1.2, -0.3, 0], 130, [0.6, 0.3, 40], "fang", PAIR),
      ]),
      ...weapon(5, pipe([0.42, 0.6, 0.2], 0, [0.38, 0.8, 24], MORTAR)),
    ],
  ),

  // The Furnace: the shell is split, and the mouth widens as it feeds.
  ...worn(
    ["a"],
    [
      // Four plates that no longer meet, and the fire in the gap.
      part(ORB, [0, -0.1, 0.02], [0.9, 1.1, 0.5], "ember"),
      part(ORB, [0.39, 0.22, 0.06], [0.68, 0.62, 0.56], "carapace", PAIR),
      part(ORB, [0.37, -0.36, 0.04], [0.64, 0.62, 0.56], "bone", PAIR),
      ...pipe([0, 0.78, 0.06], 0, [0.53, 0.44, 38], {
        ...MORTAR,
        mirror: false,
      }),
      ...pipe([0.62, 0.42, 0.04], 0, [0.28, 0.46, 34], MORTAR),
      ...on("rank", 4, 5, [
        part(ORB, [0.7, -0.4, 0], [0.3, 0.5, 0.3], "carapace", PAIR),
      ]),
      ...weapon(3, pipe([0.62, 0.06, 0.02], 80, [0.6, 0.66, 58], VENT)),
      ...weapon(4, pipe([0.56, -0.28, 0.02], 112, [0.52, 0.64, 58], VENT)),
      ...weapon(5, [
        horn([0.5, 0.42, 0.02], 66, [1.6, 0.52, -112], "bone", {
          ...PAIR,
          tip: "ember",
        }),
      ]),
    ],
  ),

  // The Reef: no front and no back. A ring of guns that closes, stage by stage.
  ...worn(
    ["b"],
    [
      part(ORB, [0, -0.04, -0.06], [1.8, 1.8, 0.46], "carapace"),
      part(ORB, [0, 0, 0.1], [0.96, 0.96, 0.62], "bone"),
      part(ORB, [0, 0.02, 0.34], [0.34, 0.38, 0.22], "eye"),
      part(ORB, [0, 0.02, 0.44], [0.09, 0.3, 0.09], "maw"),
      ...[0, 36, 88].flatMap(stub),
      ...weapon(3, [62, 113].flatMap(stub)),
      ...weapon(4, [...stub(150), ...[18, 49].map(quill)]),
      ...weapon(5, [75, 101, 166].map(quill)),
    ],
  ),
];
