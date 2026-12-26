// The Ossuary as the pilot flies it: a winged ribcage that collects bones for
// guns. Then The Cage, whose ribs open into a rack of tines with skin between
// them, or The Storm, a slim skull under antlers with lightning strung across.

import { HEX, horn, ORB, type PartDef, part, type V3 } from "../catalog";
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
  size: 1.2,
  gun: [0.2, 0.46, -0.04],
  nose: 0.86,
  back: 0.2,
  sac: [-0.42, 0.2],
  shoulder: [0.13, 0.16],
  tail: -0.6,
};

/** A long bone for a gun: a shaft from `y` on, and the two knuckles it ends in. */
const femur = (x: number, y: number, long: number, wide: number): PartDef[] => [
  part(HEX(0.72), [x, y + long / 2, 0.05], [wide, long, wide], "bone", PAIR),
  ...[-1, 1].map((side) =>
    part(
      ORB,
      [x + side * wide * 0.36, y + long, 0.05],
      [wide * 0.95, wide * 1.15, wide * 0.95],
      "fang",
      PAIR,
    ),
  ),
];

/** One rib of The Cage: out from the spine, then up into a tine. */
const rib = (y: number, long: number, curl = -112): PartDef =>
  horn([0.06, y, 0.06], 104, [long, 0.27, curl], "bone", {
    ...PAIR,
    tip: "fang",
  });
/** The skin that hangs from a rib to the one inside it. */
const web = (y: number, long: number): PartDef =>
  horn([0.06, y + 0.13, -0.04], 102, [long, 0.66, -106], "membrane", {
    ...PAIR,
    flat: 0.12,
  });

/** An antler of The Storm. All its beams leave the skull as one and part on the
 * way, so that it still holds together when a power-up bends it. */
const antler = (
  at: V3,
  heading: number,
  beams: readonly V3[],
): readonly PartDef[] =>
  beams.map((shape) =>
    horn(at, heading, shape, "bone", { ...PAIR, tip: "gleam" }),
  );

/** What the body does with each power-up it holds. */
const buffs: readonly GearPart[] = [
  // Boost: a falcon. The wings go back, and the tail opens in two long blades.
  ...on("boost", 0, 1, [
    horn([0.12, -0.42, -0.05], 152, [1.5, 0.56, 14], "bone", {
      ...PAIR,
      flat: 0.34,
      tip: "acid",
    }),
  ]),
  // Overcharge: jaws that gape round the charge.
  ...on("overcharge", 0, 1, [
    horn([0.26, 0.4, 0.12], 62, [1.7, 0.4, -140], "fang", {
      ...PAIR,
      tip: "ember",
    }),
    part(ORB, [0, 1.5, 0.06], [0.3, 0.36, 0.3], "ember"),
  ]),
  // Cloak: a shroud drawn round the bones.
  ...on("cloak", 0, 1, [
    horn([0.1, 0.62, 0.1], 128, [1.9, 0.7, 62], "carapace", {
      ...PAIR,
      flat: 0.3,
    }),
  ]),
  // Force field: a halo of loose bones that turns every blow.
  ...on(
    "force",
    0,
    1,
    [8, 42, 76, 110, 144].map((h) => {
      const a = (h * Math.PI) / 180;
      return horn(
        [Math.sin(a) * 1.36, Math.cos(a) * 1.36, 0.05],
        h + 74,
        [0.92, 0.22, 36],
        "fang",
        { ...PAIR, tip: "gleam" },
      );
    }),
  ),
];

export const FIGHTER: readonly GearPart[] = [
  // 0 body, 1 skull, 2 beak, 3 cheek fangs, 4-5 eye, 6-8 wing bones, 9-12 ribs,
  // 13-14 engines, 15 skull horns, 16 wing spurs, 17 tail fan, 18-19 rear engines.
  ...recipe("fighter", {
    0: ["stock", "b"],
    3: ["stock", "b"],
    6: ["stock"],
    7: ["stock"],
    8: ["stock", "b"],
    9: ["stock", "b"],
    10: ["stock", "b"],
    11: ["stock", "b"],
    12: ["stock", "b"],
    15: ["stock"],
    16: ["stock"],
  }),
  ...guns(MOUNTS),
  ...organs(MOUNTS),
  ...frame(MOUNTS),
  ...buffs,
  ...sacs(MOUNTS),

  ...worn(
    ["stock"],
    [
      // Skin between the finger bones, as torn as it is old.
      horn([0.08, 0.16, -0.03], 70, [1.12, 0.6, 70], "membrane", {
        ...PAIR,
        flat: 0.1,
      }),
      horn([0.08, -0.06, -0.06], 92, [0.92, 0.5, 60], "membrane", {
        ...PAIR,
        flat: 0.1,
      }),
      ...weapon(2, femur(0.36, 0.2, 0.86, 0.17)),
      ...weapon(3, [
        // The shoulders rise into two blades.
        horn([0.3, 0.2, 0.08], 62, [1.25, 0.4, -72], "bone", {
          ...PAIR,
          flat: 0.5,
          tip: "fang",
        }),
      ]),
      ...weapon(4, femur(0.72, 0.1, 0.8, 0.16)),
      ...weapon(5, [
        // The backbone comes forward over the skull as a lance.
        horn([0, 0.84, 0.08], 0, [1.04, 0.42, 0], "bone", { tip: "fang" }),
        horn([0.05, 1.3, 0.08], 42, [0.46, 0.18, -60], "fang", PAIR),
        horn([0.05, 1.02, 0.08], 50, [0.5, 0.19, -60], "fang", PAIR),
      ]),
    ],
  ),

  // The Cage: each stage hangs one more rib outside the last, and skins it over.
  ...worn(
    ["a"],
    [
      // An open chest: only the backbone, and what still beats in it.
      part(HEX(0.7), [0, -0.3, -0.02], [0.17, 1.2, 0.2], "bone"),
      part(ORB, [0, 0.0, 0.0], [0.34, 0.56, 0.26], "membrane"),
      part(ORB, [0, -0.6, 0.02], [0.44, 0.3, 0.26], "bone"),
      rib(0.28, 0.92),
      rib(0.02, 1.34),
      ...weapon(3, [rib(-0.24, 1.76), web(0.02, 1.2), web(-0.22, 1.56)]),
      ...weapon(5, [rib(-0.48, 2.16), web(-0.46, 1.96)]),
      ...weapon(4, [
        horn([0.1, 0.62, 0.1], 26, [1.1, 0.28, -38], "fang", PAIR),
      ]),
    ],
  ),

  // The Storm: antlers, one more beam at each stage, and a charge between them.
  ...worn(
    ["b"],
    [
      ...antler([0.1, 0.56, 0.08], 50, [
        [1.35, 0.3, -88],
        [1.05, 0.26, -14],
      ]),
      ...weapon(
        3,
        antler([0.1, 0.34, 0.05], 78, [
          [1.6, 0.3, -96],
          [1.35, 0.26, -44],
          [1.05, 0.22, 10],
        ]),
      ),
      ...weapon(4, antler([0.12, 0.62, 0.11], 26, [[1.4, 0.34, -50]])),
      ...weapon(5, [
        ...antler([0.12, 0.62, 0.11], 26, [[1.3, 0.26, 8]]),
        // The charge, and the two threads that hold it.
        part(ORB, [0, 1.44, 0.11], [0.26, 0.26, 0.26], "gleam"),
        horn([0, 1.44, 0.11], 42, [0.34, 0.13, 0], "gleam", PAIR),
        horn([0, 1.44, 0.11], 138, [0.34, 0.13, 0], "gleam", PAIR),
        horn([0.02, 1.44, 0.11], 100, [0.62, 0.09, -70], "gleam", PAIR),
      ]),
    ],
  ),
];
