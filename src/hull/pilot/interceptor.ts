// The Stinger as the pilot flies it: a mantis, then The Needle, one long lance
// with its wings folded, or The Sickles, two blades and no lance.

import {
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
  size: 1.15,
  gun: [0.13, 0.4, -0.02],
  nose: 0.66,
  back: 0.08,
  sac: [-0.2, 0.12],
  shoulder: [0.1, 0.22],
  tail: -0.8,
};

/** A scythe: a thin arm, then a pale blade with a heel. Both follow one curve
 * from one root, so they swing together. */
const scythe = (
  pos: V3,
  heading: number,
  [length, width, curl]: V3,
  tip: PaletteKey = "bone",
): PartDef[] =>
  [
    { from: 0, to: 0.44, girth: 1 },
    { from: 0.38, to: 1, girth: 2.6 },
  ].map(({ from, to, girth }) => {
    const h = horn(
      pos,
      heading,
      [length, width * girth, curl],
      from ? "fang" : "carapace",
      { ...PAIR, flat: from ? 0.24 : 0.7, ...(from && { tip }) },
    );
    return { ...h, prim: { ...h.prim, from, to } as PartDef["prim"] };
  });

const POWERS: readonly GearPart[] = [
  // Boost: a dart, with two streamers.
  ...on("boost", 0, 1, [
    horn([0.08, -0.7, 0.02], 172, [1.5, 0.24, 8], "bone", {
      ...PAIR,
      flat: 0.5,
      tip: "acid",
    }),
  ]),
  // Overcharge: a fork, and the charge that it holds.
  ...on("overcharge", 0, 1, [
    horn([0.12, 0.4, 0.08], 32, [1.7, 0.26, -58], "bone", {
      ...PAIR,
      tip: "ichor",
    }),
    part(ORB, [0, 1.5, 0.1], [0.34, 0.42, 0.32], "ichor"),
  ]),
  // Cloak: the wing cases of a beetle shut over it.
  ...on("cloak", 0, 1, [
    horn([0.06, 0.42, 0.06], 138, [2.1, 0.74, 62], "carapace", {
      ...PAIR,
      flat: 0.36,
    }),
  ]),
  // Force field: a star of needles.
  ...on(
    "force",
    0,
    1,
    [30, 60, 90, 120, 150].map((h) =>
      horn([0.08, 0.1, -0.12], h, [1.4, 0.2, 0], "fang", {
        ...PAIR,
        tip: "gleam",
      }),
    ),
  ),
];

export const INTERCEPTOR: readonly GearPart[] = [
  // 0 thorax, 1 lance, 2-3 eye, 4 waist, 5-7 abdomen, 8 scythes, 9 shoulders,
  // 10 hip blades, 11-12 engines, 13-14 barbs, 15 second blades, 16-17 third engine.
  ...recipe("interceptor", {
    1: ["stock"],
    5: ["stock", "b"],
    6: ["stock", "b"],
    7: ["stock", "b"],
    8: ["stock"],
    9: ["stock", "b"],
    10: ["stock", "b"],
    13: [],
    14: [],
    15: [],
  }).filter((p) => p.worn?.length !== 0),
  ...guns(MOUNTS),
  ...organs(MOUNTS),
  ...frame(MOUNTS),
  ...sacs(MOUNTS),
  ...POWERS,

  ...worn(
    ["stock"],
    [
      ...weapon(2, [
        horn([0, 0.6, 0.02], 0, [1.2, 0.3, 0], "bone", { tip: "fang" }),
      ]),
      ...weapon(3, [
        horn([0.1, 0, -0.03], 92, [1.55, 0.36, 100], "carapace", {
          ...PAIR,
          flat: 0.42,
          tip: "fang",
        }),
      ]),
      ...weapon(4, [
        horn([0.12, 0.42, 0.02], 30, [0.95, 0.22, -46], "fang", PAIR),
      ]),
      ...weapon(5, [
        horn([0, -1, 0], 180, [1, 0.22, 0], "bone", { tip: "fang" }),
        horn([0.12, -0.7, -0.02], 140, [0.9, 0.24, 40], "bone", {
          ...PAIR,
          flat: 0.42,
          tip: "fang",
        }),
      ]),
    ],
  ),
  // The Needle: longer at every stage, with nothing out to the sides.
  ...worn(
    ["a"],
    [
      horn([0, 0.1, -0.01], 180, [1.9, 0.4, 0], "bone", { tip: "fang" }),
      horn([0.07, 0.3, 0.02], 170, [1.35, 0.2, 14], "carapace", {
        ...PAIR,
        flat: 0.6,
      }),
      ...weapon(
        0,
        [horn([0, 0.3, 0.02], 0, [1.25, 0.36, 0], "bone", { tip: "fang" })],
        3,
      ),
      ...weapon(
        2,
        [horn([0.06, 0.86, 0], 146, [0.46, 0.2, -30], "fang", PAIR)],
        5,
      ),
      ...weapon(
        3,
        [horn([0, 0.3, 0.02], 0, [1.6, 0.4, 0], "bone", { tip: "fang" })],
        5,
      ),
      ...weapon(3, [
        horn([0.08, -0.8, -0.02], 152, [0.95, 0.3, 24], "carapace", {
          ...PAIR,
          flat: 0.42,
          tip: "fang",
        }),
      ]),
      ...weapon(
        4,
        [horn([0.08, 0.5, 0], 142, [0.62, 0.22, -36], "fang", PAIR)],
        5,
      ),
      ...weapon(5, [
        horn([0, 0, 0.02], 9, [1.95, 0.27, -15], "bone", {
          ...PAIR,
          tip: "fang",
        }),
        part(ORB, [0, 1.15, 0.02], [0.12, 1.2, 0.09], "gleam"),
        // The two side needles, each held off on a strut.
        horn([0.46, -0.72, 0.02], 1, [1.5, 0.17, -5], "fang", PAIR),
        horn([0.46, -0.66, 0.02], 181, [0.5, 0.17, 5], "fang", PAIR),
        horn([0.08, 0.16, -0.03], 136, [0.86, 0.26, 14], "carapace", {
          ...PAIR,
          flat: 0.5,
        }),
      ]),
    ],
  ),
  // The Sickles: great blades that reach ahead of the head.
  ...worn(
    ["b"],
    [
      ...weapon(0, scythe([0.08, 0.16, 0.02], 100, [2.1, 0.24, -150]), 5),
      ...weapon(2, [
        horn([0.08, 0.46, 0.02], 34, [0.62, 0.18, -70], "fang", PAIR),
      ]),
      ...weapon(3, scythe([0.08, -0.06, -0.02], 92, [1.7, 0.22, 130])),
      ...weapon(4, [
        horn([0.1, -0.5, -0.03], 146, [1.1, 0.26, 44], "bone", {
          ...PAIR,
          flat: 0.42,
          tip: "fang",
        }),
      ]),
      ...weapon(5, scythe([0.08, 0.1, 0.04], 101, [3.05, 0.3, -212], "gleam")),
    ],
  ),
];
