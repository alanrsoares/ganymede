// The Leviathan as the pilot flies it: domes with a gun on each flank, then The
// Furnace, one great mouth of fire, or The Reef, a shell with guns all round.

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
  size: 1.4,
  gun: [0.44, 0.6, 0],
  nose: 0.86,
  back: 0.14,
  sac: [-0.5, 0.26],
  shoulder: [0.44, 0.2],
  tail: -0.8,
};

export const HEAVY: readonly GearPart[] = [
  // 0-3 domes, 4 jaw, 5-6 tusks, 7-8 eye, 9 stub wings, 10-12 flank guns,
  // 13 rear fins, 14-15 engines, 16-18 back spines, 19 shoulder horns, 20 rear nozzle.
  ...recipe("heavy", {
    4: ["stock", "b"],
    5: ["stock", "a"],
    6: ["stock"],
    11: ["stock", "b"],
    12: ["stock"],
    13: ["stock", "a"],
    19: ["stock", "a"],
  }),
  ...gear(MOUNTS),

  // Placeholders from here on.
  ...worn(
    ["stock"],
    [
      ...weapon(2, [
        part(HEX(0.8), [0.72, 0.86, 0], [0.24, 0.4, 0.24], "bone", PAIR),
      ]),
      ...weapon(3, [
        part(HEX(0.8), [0, 0.12, 0.34], [0.36, 0.6, 0.3], "sinew"),
        part(ORB, [0, 0.42, 0.36], [0.24, 0.16, 0.2], "ichor"),
      ]),
      ...weapon(4, [
        part(ORB, [1.02, -0.06, 0], [0.28, 0.8, 0.32], "carapace", PAIR),
        part(HEX(0.8), [1.02, 0.42, 0], [0.18, 0.44, 0.18], "sinew", PAIR),
      ]),
      ...weapon(5, [
        part(ORB, [0.72, 1.06, 0], [0.18, 0.18, 0.18], "ichor", PAIR),
        part(ORB, [1.02, 0.66, 0], [0.14, 0.16, 0.14], "ichor", PAIR),
      ]),
    ],
  ),
  // The Furnace: a mortar for a face, and chimneys down the back.
  ...worn(
    ["a"],
    [
      part(HEX(1.25), [0, 0.9, 0.04], [0.62, 0.62, 0.5], "sinew"),
      part(ORB, [0, 1.18, 0.06], [0.48, 0.24, 0.4], "ichor"),
      part(ORB, [0.72, 0.56, 0], [0.24, 0.28, 0.24], "ichor", PAIR),
      ...weapon(3, [
        part(HEX(0.7), [0.36, -0.36, 0.3], [0.22, 0.56, 0.22], "sinew", PAIR),
        part(ORB, [0.36, -0.1, 0.32], [0.14, 0.16, 0.14], "ichor", PAIR),
      ]),
      ...weapon(5, [
        horn([0.44, 0.7, 0], 34, [0.96, 0.36, -66], "bone", {
          ...PAIR,
          tip: "ichor",
        }),
        horn([0.7, -0.2, -0.02], 116, [0.8, 0.5, 30], "carapace", {
          ...PAIR,
          flat: 0.44,
          tip: "ichor",
        }),
      ]),
    ],
  ),
  // The Reef: a barrel for every side.
  ...worn(
    ["b"],
    [
      ...[50, 90].map((h) =>
        horn(
          [0.8 - h * 0.001, 0.62 - h * 0.007, 0.04],
          h,
          [0.62, 0.26, 0],
          "sinew",
          { ...PAIR, tip: "acid" },
        ),
      ),
      ...weapon(3, [
        horn([0.6, -0.5, 0.04], 130, [0.66, 0.26, 0], "sinew", {
          ...PAIR,
          tip: "acid",
        }),
      ]),
      ...weapon(5, [
        horn([0.72, 0.5, 0.06], 24, [0.72, 0.24, 0], "sinew", {
          ...PAIR,
          tip: "acid",
        }),
        horn([0.8, 0.24, 0.05], 70, [0.84, 0.22, 0], "fang", PAIR),
        horn([0.74, -0.3, 0.05], 110, [0.84, 0.22, 0], "fang", PAIR),
      ]),
    ],
  ),
];
