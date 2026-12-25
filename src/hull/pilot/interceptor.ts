// The Stinger as the pilot flies it: a mantis, then The Needle, one long lance
// with its wings folded, or The Sickles, two blades and no lance.

import { horn, ORB, part } from "../catalog";
import {
  type GearPart,
  gear,
  type Mounts,
  PAIR,
  recipe,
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

export const INTERCEPTOR: readonly GearPart[] = [
  // 0 thorax, 1 lance, 2-3 eye, 4 waist, 5-7 abdomen, 8 scythes, 9 shoulders,
  // 10 hip blades, 11-12 engines, 13-14 barbs, 15 second blades, 16-17 third engine.
  ...recipe("interceptor", {
    1: ["stock", "a"],
    8: ["stock"],
    10: ["stock", "b"],
    13: ["stock"],
    14: ["stock"],
    15: ["stock"],
  }),
  ...gear(MOUNTS),

  // Placeholders from here on.
  ...worn(
    ["stock"],
    [
      ...weapon(2, [
        horn([0.12, 0.36, 0.04], 4, [0.8, 0.14, -8], "sinew", {
          ...PAIR,
          tip: "acid",
        }),
      ]),
      ...weapon(3, [
        horn([0.24, 0.24, 0.02], 10, [0.72, 0.14, -14], "sinew", {
          ...PAIR,
          tip: "acid",
        }),
      ]),
      ...weapon(4, [
        horn([0.3, 0.02, 0.04], 60, [0.6, 0.18, -60], "fang", PAIR),
      ]),
      ...weapon(5, [part(ORB, [0, 1.3, 0.04], [0.14, 0.4, 0.14], "acid")]),
    ],
  ),
  // The Needle: longer at every stage, with nothing out to the sides.
  ...worn(
    ["a"],
    [
      horn([0, 0.66, 0.03], 0, [1.2, 0.24, 0], "bone", { tip: "fang" }),
      horn([0.12, 0.2, 0], 168, [1.3, 0.28, 10], "bone", {
        ...PAIR,
        flat: 0.42,
        tip: "fang",
      }),
      ...weapon(3, [
        horn([0.1, 0.4, 0.05], 3, [1.1, 0.13, -4], "sinew", {
          ...PAIR,
          tip: "acid",
        }),
      ]),
      ...weapon(5, [
        horn([0, 1.2, 0.05], 0, [1.1, 0.2, 0], "fang", { tip: "gleam" }),
        horn([0.14, 0.5, 0.02], 26, [0.6, 0.2, -34], "carapace", {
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
      horn([0.1, 0.16, 0.02], 104, [1.9, 0.44, -168], "bone", {
        ...PAIR,
        flat: 0.42,
        tip: "fang",
      }),
      ...weapon(3, [
        horn([0.12, -0.1, 0], 132, [1.7, 0.36, -140], "carapace", {
          ...PAIR,
          flat: 0.42,
          tip: "fang",
        }),
      ]),
      ...weapon(5, [
        horn([0.12, 0.3, 0.05], 76, [2.2, 0.4, -170], "fang", {
          ...PAIR,
          flat: 0.42,
          tip: "gleam",
        }),
      ]),
    ],
  ),
];
