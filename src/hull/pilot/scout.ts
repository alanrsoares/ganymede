// The Lamprey as the pilot flies it: a thin eel, then The Maw, all mouth, or
// The Shoal, a mother with her young along both flanks.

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
  gun: [0.18, 0.56, -0.04],
  nose: 0.84,
  back: 0.24,
  sac: [-0.24, 0.16],
  shoulder: [0.12, 0.28],
  tail: -0.5,
};
/** The throat of The Maw stays clear: its gear sits round the rim. */
const RIM: Mounts = {
  ...MOUNTS,
  gun: [0.6, 0.62, -0.04],
  nose: 1.05,
  shoulder: [0.16, -0.02],
};

const RAD = Math.PI / 180;
type Oval = readonly [y: number, wide: number, high: number, z?: number];

/** A horn with fewer rings or with teeth of its own. */
const cut = (
  { prim, ...rest }: PartDef,
  shape: { rings?: number; barbs?: number },
): PartDef => ({ ...rest, prim: { ...prim, ...shape } as PartDef["prim"] });

/** A sucker mouth that looks at the viewer: a red gum, a dark throat, and teeth
 * all the way round that point into it. */
const mouth = ([y, w, h, z = 0]: Oval, teeth: number): PartDef[] => [
  part(ORB, [0, y, z - 0.06], [w * 1.2, h * 1.2, 0.26], "bone"),
  part(ORB, [0, y, z - 0.02], [w * 1.04, h * 1.04, 0.24], "blood"),
  part(ORB, [0, y, z + 0.01], [w * 0.8, h * 0.8, 0.22], "maw"),
  ...Array.from({ length: teeth }, (_, i) => {
    const a = (180 * (i + 0.5)) / teeth;
    return cut(
      horn(
        [
          Math.sin(a * RAD) * w * 0.5,
          y + Math.cos(a * RAD) * h * 0.5,
          z + 0.08,
        ],
        a + 180,
        [0.06 + w * 0.17, 0.06 + w * 0.08, 0],
        "fang",
        PAIR,
      ),
      { rings: 3 },
    );
  }),
];

/** A toothed jaw on the rim of a mouth, `a` degrees round it from the nose. */
const jaw = (
  [y, w, h]: Oval,
  a: number,
  [length, width, curl]: V3,
  color: PaletteKey,
): PartDef =>
  cut(
    horn(
      [Math.sin(a * RAD) * w * 0.52, y + Math.cos(a * RAD) * h * 0.52, -0.08],
      a + 14,
      [length, width, curl],
      color,
      { ...PAIR, tip: "fang" },
    ),
    { barbs: 5 },
  );

/** Bat skin and the bones that hold it. */
const web = (
  pos: V3,
  heading: number,
  span: number,
  fingers: number,
  spread: number,
): PartDef[] =>
  [true, false].map((skin) =>
    part(
      { kind: "wing", span, fingers, spread, torn: 0.35, skin },
      pos,
      [1, 1, 1],
      skin ? "carapace" : "bone",
      { ...PAIR, rot: [0, 0, 0 - heading] },
    ),
  );

/** One of the young: a tadpole with a lamp in its head. */
const young = ([x, y, z]: V3, s: number): PartDef[] => [
  horn([x, y, z], 170, [1.05 * s, 0.32 * s, 38], "bone", {
    ...PAIR,
    tip: "carapace",
  }),
  ...[-1, 1].map((side) =>
    horn(
      [x, y - 0.2 * s, z - 0.02],
      180 - side * 62,
      [0.32 * s, 0.18 * s, side * 34],
      "carapace",
      { ...PAIR, flat: 0.4 },
    ),
  ),
  part(
    ORB,
    [x, y - 0.07 * s, z + 0.1 * s],
    [0.18 * s, 0.22 * s, 0.14 * s],
    "acid",
    PAIR,
  ),
];

const POWERS: readonly GearPart[] = [
  // Boost: it swims like a squid, two long arms behind it.
  ...on("boost", 0, 1, [
    horn([0.1, -0.3, 0.02], 168, [1.75, 0.28, 10], "bone", {
      ...PAIR,
      flat: 0.6,
      tip: "acid",
    }),
  ]),
  // Overcharge: feelers open round a charge.
  ...worn(
    ["stock", "b"],
    on("overcharge", 0, 1, [
      horn([0.16, 0.72, 0.08], 46, [1.2, 0.26, -88], "bone", {
        ...PAIR,
        tip: "ichor",
      }),
      part(ORB, [0, 1.46, 0.08], [0.34, 0.38, 0.32], "ichor"),
    ]),
  ),
  ...worn(
    ["a"],
    on("overcharge", 0, 1, [
      horn([0.3, 0.9, -0.1], 22, [0.95, 0.26, -64], "bone", {
        ...PAIR,
        tip: "ichor",
      }),
      part(ORB, [0, 1.52, 0], [0.44, 0.44, 0.34], "ichor"),
    ]),
  ),
  // Cloak: a mantle closes over the fins.
  ...on("cloak", 0, 1, [
    horn([0.12, 0.66, -0.16], 126, [2.1, 0.8, 74], "carapace", {
      ...PAIR,
      flat: 0.3,
      tip: "bone",
    }),
  ]),
  // Force field: an anemone, every arm out.
  ...on(
    "force",
    0,
    1,
    [16, 46, 76, 106, 136, 163].map((h) =>
      horn(
        [Math.sin(h * RAD) * 0.2, 0.08 + Math.cos(h * RAD) * 0.4, -0.12],
        h - 14,
        [1.25, 0.2, 40],
        "fang",
        { ...PAIR, tip: "gleam" },
      ),
    ),
  ),
];

const M1: Oval = [0.58, 0.62, 0.56];
const M3: Oval = [0.57, 1, 0.8];
const M5: Oval = [0.56, 1.4, 1.04];

export const SCOUT: readonly GearPart[] = [
  // 0 body, 1 tail, 2 spine, 3 mouth, 4 teeth, 5-6 eye, 7 fins, 8 rear fins,
  // 9-10 gill engines, 11 barbels, 12 spurs, 13 flukes, 14-15 third engine.
  ...recipe("scout", {
    0: ["stock"],
    2: ["stock", "b"],
    3: [],
    4: ["stock"],
    7: [],
    8: ["stock", "a"],
    9: ["stock", "b"],
    11: [],
    12: [],
  }).filter((p) => p.worn?.length !== 0),
  ...worn(["stock", "b"], [...guns(MOUNTS), ...frame(MOUNTS)]),
  ...worn(["a"], [...guns(RIM), ...frame(RIM)]),
  ...organs(MOUNTS),
  ...sacs(MOUNTS),
  ...POWERS,

  ...worn(
    ["stock"],
    [
      ...weapon(0, mouth([1, 0.42, 0.38, 0.12], 5)),
      // Crescents first, then the broad wings of a ray.
      ...weapon(
        0,
        [
          horn([0.08, 0.42, 0], 88, [0.98, 0.52, 78], "bone", {
            ...PAIR,
            flat: 0.32,
            tip: "carapace",
          }),
        ],
        3,
      ),
      ...weapon(2, [horn([0.17, 0.9, 0], 40, [0.72, 0.17, -74], "fang", PAIR)]),
      ...weapon(3, web([0.02, 0.5, -0.02], 88, 1.5, 3, 1.15)),
      ...weapon(4, [
        horn([0.2, 0.7, 0], 62, [0.95, 0.2, -70], "bone", {
          ...PAIR,
          tip: "fang",
        }),
      ]),
      ...weapon(5, web([0.02, -0.3, -0.04], 112, 0.9, 2, 0.9)),
    ],
  ),
  // The Maw: the mouth opens until the eye looks out of the throat.
  ...worn(
    ["a"],
    [
      part(ORB, [0.31, -0.02, 0], [0.18, 0.42, 0.2], "sinew", PAIR),
      part(ORB, [0, 0.16, -0.1], [0.5, 0.9, 0.3], "bone"),
      ...weapon(0, [...mouth(M1, 7), jaw(M1, 48, [0.86, 0.3, -96], "bone")], 3),
      ...weapon(2, [jaw(M1, 84, [0.7, 0.26, -80], "carapace")], 3),
      ...weapon(
        3,
        [
          ...mouth(M3, 8),
          jaw(M3, 42, [0.84, 0.32, -96], "bone"),
          jaw(M3, 88, [1.06, 0.38, -96], "carapace"),
        ],
        5,
      ),
      ...weapon(4, [jaw(M3, 126, [1.0, 0.36, -104], "bone")], 5),
      ...weapon(5, [
        ...mouth(M5, 11),
        jaw(M5, 34, [0.8, 0.34, -92], "bone"),
        jaw(M5, 72, [1.05, 0.4, -98], "carapace"),
        jaw(M5, 112, [1.35, 0.46, -112], "bone"),
      ]),
    ],
  ),
  // The Shoal: the young hold on along the flanks, a pair for each stage.
  ...worn(
    ["b"],
    [
      part(ORB, [0, 0.5, 0], [0.34, 1.0, 0.36], "bone"),
      ...mouth([1.02, 0.32, 0.3, 0.1], 4),
      ...weapon(1, young([0.64, 0.5, 0.04], 1)),
      ...weapon(2, [horn([0.1, 0.9, 0], 30, [0.9, 0.12, -60], "fang", PAIR)]),
      ...weapon(3, young([1.02, 0.18, 0.04], 1)),
      ...weapon(4, [
        horn([0.08, 0.76, 0], 60, [1.1, 0.14, -80], "bone", {
          ...PAIR,
          tip: "fang",
        }),
      ]),
      ...weapon(5, young([1.4, -0.14, 0.04], 1)),
    ],
  ),
];
