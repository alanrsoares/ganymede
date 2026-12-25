// The Ossuary as the pilot flies it: a winged ribcage, then The Cage, whose ribs
// open like a hand, or The Storm, a skull under a crown of antlers.

import { HEX, horn, ORB, part } from "../catalog";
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
  size: 1.2,
  gun: [0.2, 0.46, -0.04],
  nose: 0.86,
  back: 0.2,
  sac: [-0.42, 0.2],
  shoulder: [0.13, 0.16],
  tail: -0.6,
};

export const FIGHTER: readonly GearPart[] = [
  // 0 body, 1 skull, 2 beak, 3 cheek fangs, 4-5 eye, 6-8 wing bones, 9-12 ribs,
  // 13-14 engines, 15 skull horns, 16 wing spurs, 17 tail fan, 18-19 rear engines.
  ...recipe("fighter", {
    3: ["stock", "b"],
    6: ["stock"],
    7: ["stock", "b"],
    8: ["stock"],
    9: ["stock", "b"],
    10: ["stock", "b"],
    11: ["stock", "b"],
    12: ["stock", "b"],
    15: ["stock", "a"],
    16: ["stock"],
  }),
  ...gear(MOUNTS),

  // Placeholders from here on.
  ...worn(
    ["stock"],
    [
      ...weapon(2, [
        horn([0.28, 0.36, 0.04], 4, [0.7, 0.17, -10], "sinew", {
          ...PAIR,
          tip: "acid",
        }),
      ]),
      ...weapon(3, [
        horn([0.56, 0.4, 0.04], 10, [0.66, 0.17, -14], "sinew", {
          ...PAIR,
          tip: "acid",
        }),
      ]),
      ...weapon(4, [
        horn([0.84, 0.26, 0.03], 18, [0.6, 0.16, -20], "fang", PAIR),
      ]),
      ...weapon(5, [
        part(HEX(0.7), [0, 1.02, 0.12], [0.2, 0.62, 0.2], "sinew"),
        part(ORB, [0, 1.34, 0.12], [0.15, 0.2, 0.15], "acid"),
      ]),
    ],
  ),
  // The Cage: ribs that reach forward round an open chest.
  ...worn(
    ["a"],
    [
      ...[0, 1, 2].map((i) =>
        horn(
          [0.1, 0.26 - i * 0.24, 0.05],
          74 + i * 12,
          [1.16 - i * 0.1, 0.2, -76],
          "fang",
          PAIR,
        ),
      ),
      ...weapon(3, [
        horn([0.1, -0.44, 0.04], 112, [1.2, 0.2, -84], "fang", PAIR),
      ]),
      ...weapon(5, [
        horn([0.12, 0.34, 0], 84, [1.7, 0.26, -96], "bone", {
          ...PAIR,
          tip: "ichor",
        }),
        horn([0.12, 0.14, -0.02], 100, [1.3, 0.5, -60], "carapace", {
          ...PAIR,
          flat: 0.24,
        }),
      ]),
    ],
  ),
  // The Storm: antlers that hold the charge.
  ...worn(
    ["b"],
    [
      horn([0.12, 0.62, 0.08], 34, [1.0, 0.2, 34], "bone", {
        ...PAIR,
        tip: "gleam",
      }),
      horn([0.36, 0.98, 0.08], 2, [0.42, 0.13, 20], "bone", {
        ...PAIR,
        tip: "gleam",
      }),
      ...weapon(3, [
        horn([0.14, 0.44, 0.06], 66, [1.1, 0.2, 40], "bone", {
          ...PAIR,
          tip: "gleam",
        }),
        horn([0.56, 0.66, 0.06], 24, [0.46, 0.13, 24], "bone", {
          ...PAIR,
          tip: "gleam",
        }),
      ]),
      ...weapon(5, [
        horn([0.14, 0.2, 0.04], 96, [1.3, 0.22, 44], "bone", {
          ...PAIR,
          tip: "gleam",
        }),
        part(ORB, [0, 1.3, 0.1], [0.24, 0.24, 0.24], "gleam"),
      ]),
    ],
  ),
];
