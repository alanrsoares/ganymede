// The Lamprey as the pilot flies it: a thin eel, then The Maw, all mouth, or
// The Shoal, a mother with her young along both flanks.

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
  gun: [0.18, 0.56, -0.04],
  nose: 0.84,
  back: 0.24,
  sac: [-0.24, 0.16],
  shoulder: [0.12, 0.28],
  tail: -0.5,
};

export const SCOUT: readonly GearPart[] = [
  // 0 body, 1 tail, 2 spine, 3 mouth, 4 teeth, 5-6 eye, 7 fins, 8 rear fins,
  // 9-10 gill engines, 11 barbels, 12 spurs, 13 flukes, 14-15 third engine.
  ...recipe("scout", {
    4: ["stock", "b"],
    7: ["stock"],
    8: ["stock", "a"],
    11: ["stock", "b"],
    12: ["stock"],
  }),
  ...gear(MOUNTS),

  // Placeholders from here on.
  ...worn(
    ["stock"],
    [
      ...weapon(2, [
        horn([0.17, 0.74, 0.04], 22, [0.52, 0.15, -44], "fang", PAIR),
      ]),
      ...weapon(3, [
        part(ORB, [0.54, 0.24, 0.08], [0.18, 0.46, 0.18], "sinew", PAIR),
        part(ORB, [0.54, 0.5, 0.08], [0.11, 0.15, 0.11], "acid", PAIR),
      ]),
      ...weapon(4, [
        horn([0.5, 0.36, 0.04], 40, [0.5, 0.17, 40], "fang", PAIR),
      ]),
      ...weapon(5, [
        part(ORB, [0.74, 0, 0.08], [0.17, 0.42, 0.17], "sinew", PAIR),
        part(ORB, [0.74, 0.24, 0.08], [0.1, 0.14, 0.1], "acid", PAIR),
      ]),
    ],
  ),
  // The Maw: a wide ring of jaws round a dark throat.
  ...worn(
    ["a"],
    [
      part(ORB, [0, 0.88, 0.02], [0.72, 0.46, 0.34], "maw"),
      horn([0.2, 0.52, 0.03], 62, [0.92, 0.32, -104], "bone", {
        ...PAIR,
        tip: "fang",
      }),
      horn([0.36, 0.86, 0.06], -40, [0.24, 0.12, -20], "fang", PAIR),
      horn([0.16, 0.7, 0.1], 8, [0.3, 0.12, -40], "fang", PAIR),
      ...weapon(3, [
        horn([0.22, 0.34, 0], 82, [1.1, 0.36, -92], "carapace", {
          ...PAIR,
          flat: 0.5,
          tip: "fang",
        }),
      ]),
      ...weapon(5, [
        horn([0.24, 0.1, -0.03], 98, [1.6, 0.44, -112], "bone", {
          ...PAIR,
          flat: 0.5,
          tip: "fang",
        }),
        part(ORB, [0, 0.98, 0.06], [0.26, 0.24, 0.2], "acid"),
      ]),
    ],
  ),
  // The Shoal: the young hold on along the flanks, a pair for each stage.
  ...worn(
    ["b"],
    [
      ...[0, 1, 2].flatMap((i) =>
        weapon(1 + 2 * i, [
          part(
            ORB,
            [0.4 + i * 0.24, 0.36 - i * 0.26, 0.05],
            [0.2, 0.46, 0.2],
            "bone",
            PAIR,
          ),
          horn(
            [0.4 + i * 0.24, 0.2 - i * 0.26, 0.03],
            168,
            [0.56, 0.18, -30],
            "carapace",
            PAIR,
          ),
          part(
            ORB,
            [0.4 + i * 0.24, 0.56 - i * 0.26, 0.09],
            [0.1, 0.13, 0.1],
            "acid",
            PAIR,
          ),
        ]),
      ),
    ],
  ),
];
