// The six enemy bases of the stages. Each has its own body, and all have the same
// heart: one eye in the middle, which is what the pilot must break, in eight shares
// of armour that come off it one by one (hull/stations.ts has the grammar).
//
// +Y is down the screen, toward the pilot. One unit is the radius of the core.

import { HEX, horn, ORB, type PartDef, part } from "./catalog";
import { around, BASE_PLATES, BREAKS, clasp, rig } from "./ring";

type V3 = [number, number, number];

const heart = (shell: PartDef["color"], wide = 1.36): PartDef[] => [
  part(ORB, [0, 0, -0.16], [wide, wide, 0.6], shell),
  part(ORB, [0, 0, 0.1], [0.78, 0.78, 0.66], "eye"),
];

/** The eight shares: each part of one comes loose with it. `off` turns the ring. */
const shares = (
  make: (
    deg: number,
    on: (r: number, z: number, off?: number) => V3,
    i: number,
  ) => PartDef[],
  r = 0.8,
): PartDef[] =>
  around(BASE_PLATES, (deg, on, i) =>
    make(deg, on, i).map((p) => ({
      ...p,
      rig: rig(on(r, 0), 1 + BREAKS[i]),
    })),
  );

const lamp = (at: V3, size = 0.13): PartDef =>
  part(ORB, at, [size, size, size * 0.8], "acid");

/** A fence of bone stakes round a watching eye: two rows, no two alike, lashed to
 * a rail. Outline: a broken crown of spikes. */
const PICKET: readonly PartDef[] = [
  ...heart("sinew"),
  ...around(16, (deg, on, i) => [
    horn(
      on(0.72, -0.3),
      deg + (i % 3) * 7 - 7,
      [0.72 + 0.16 * ((i * 5) % 4), 0.2, 6],
      "sinew",
      { tip: "bone" },
    ),
  ]),
  ...shares((deg, on, i) => [
    horn(
      on(0.62, 0.02, -11),
      deg - 15,
      [0.78 + 0.14 * (i % 3), 0.27, 8],
      "bone",
      {
        tip: "fang",
        lift: 0.14,
      },
    ),
    horn(
      on(0.64, -0.04, 11),
      deg + 9,
      [0.56 + 0.1 * (i % 2), 0.22, -6],
      "bone",
      {
        tip: "fang",
        lift: 0.1,
      },
    ),
    part(HEX(0.9), on(0.9, 0.1), [0.13, 0.72, 0.13], "carapace", {
      rot: [0, 0, 84 - deg],
    }),
    lamp(on(0.62, 0.2)),
  ]),
];

/** A charnel house: skulls that face out, shoulder to shoulder, on a wheel of long
 * bones. Outline: a round wall of heads. */
const OSSUARY: readonly PartDef[] = [
  ...heart("carapace"),
  // The long bones, a knuckle on each end.
  ...around(8, (deg, on) => [
    part(HEX(0.8), on(1.06, -0.34, 22), [0.14, 0.8, 0.14], "bone", {
      rot: [0, 0, -deg - 22],
    }),
    part(ORB, on(1.47, -0.34, 19), [0.2, 0.22, 0.2], "bone"),
    part(ORB, on(1.47, -0.34, 25), [0.2, 0.22, 0.2], "bone"),
  ]),
  ...shares((deg, on) => {
    const rot: V3 = [0, 0, -deg];
    return [
      part(ORB, on(0.84, 0.06), [0.52, 0.56, 0.5], "bone", { rot }),
      // The face: a brow over two sockets, the nose, and a jaw with teeth.
      part(HEX(0.7), on(1.08, 0.02), [0.36, 0.26, 0.3], "bone", { rot }),
      part(ORB, on(0.97, 0.24, -7), [0.17, 0.15, 0.14], "maw"),
      part(ORB, on(0.97, 0.24, 7), [0.17, 0.15, 0.14], "maw"),
      part(ORB, on(1.1, 0.19), [0.07, 0.1, 0.08], "maw"),
      ...[-4.5, 0, 4.5].map((off) =>
        part(HEX(0.9), on(1.2, 0.06, off), [0.08, 0.1, 0.16], "fang", { rot }),
      ),
      lamp(on(0.58, 0.2), 0.11),
    ];
  }),
];

/** `at`: the knuckle, as an angle round the palm and how far out. `off`: where the
 * finger points. */
const FINGERS = [
  { at: -42, off: -30, palm: 1.0, bones: [0.5, 0.36, 0.26], w: 0.27 },
  { at: -15, off: -11, palm: 1.1, bones: [0.58, 0.42, 0.3], w: 0.3 },
  { at: 13, off: 9, palm: 1.12, bones: [0.62, 0.46, 0.3], w: 0.31 },
  { at: 40, off: 29, palm: 1.02, bones: [0.54, 0.4, 0.28], w: 0.29 },
  { at: 104, off: 66, palm: 0.72, bones: [0.56, 0.42, 0], w: 0.35 }, // the thumb
] as const;
const RAD = Math.PI / 180;
const knuckle = ({ at, palm }: (typeof FINGERS)[number], s = 1): V3 => [
  Math.sin(at * RAD) * palm * s,
  Math.cos(at * RAD) * palm * s,
  0,
];

/** One finger from its knuckle, bone by bone, each bent a little more in. It turns
 * as a whole, over the palm. */
const finger = (one: (typeof FINGERS)[number], i: number): PartDef[] => {
  const { off, bones, w } = one;
  const bend = -Math.sign(off) * 9;
  const root = knuckle(one);
  let at = root;
  const made = bones.filter(Boolean).flatMap((long, k, all) => {
    const h = off + bend * k;
    const from = at;
    const to = (s: number): V3 => [
      from[0] + Math.sin(h * RAD) * long * s,
      from[1] + Math.cos(h * RAD) * long * s,
      0.02 + 0.03 * k,
    ];
    at = to(1);
    const thick = w * (1 - 0.17 * k);
    return [
      part(ORB, from, [thick * 0.98, thick * 0.98, thick], "bone"),
      k === all.length - 1
        ? horn(to(0.1), h, [long * 1.15, thick * 0.86, bend * 2], "bone", {
            tip: "fang",
          })
        : part(HEX(0.78), to(0.5), [thick * 0.78, long, thick * 0.8], "bone", {
            rot: [0, 0, -h],
          }),
    ];
  });
  return made.map((p) => clasp(p, root, -off * RAD * 0.62, i * 0.9, 0.035));
};

/** A dead hand on its back, with an eye in the palm: it opens when nothing wards
 * it, and shuts as it is hurt. The eight bones of the wrist are its armour.
 * Outline: an open hand. */
const HAND: readonly PartDef[] = [
  ...heart("carapace", 1.5),
  // The heel of the hand, and the two bones of the arm it was torn from.
  part(ORB, [0, -0.62, -0.2], [1.1, 0.9, 0.5], "carapace"),
  part(HEX(0.8), [-0.2, -1.22, -0.24], [0.24, 0.8, 0.24], "bone", {
    rot: [0, 0, 176],
  }),
  part(HEX(0.8), [0.2, -1.16, -0.24], [0.2, 0.7, 0.2], "bone", {
    rot: [0, 0, 186],
  }),
  // The ball of the hand, and under its skin a bone to each knuckle.
  part(ORB, [0, 0.42, -0.24], [1.72, 1.34, 0.46], "carapace"),
  part(ORB, [0.5, -0.1, -0.16], [0.8, 0.74, 0.46], "carapace"),
  ...FINGERS.map((one) =>
    part(
      HEX(0.9),
      [knuckle(one, 0.72)[0], knuckle(one, 0.72)[1], -0.06],
      [0.19, one.palm * 0.6, 0.22],
      "sinew",
      { rot: [0, 0, -one.at] },
    ),
  ),
  ...FINGERS.flatMap(finger),
  ...shares(
    (deg, on, i) => [
      part(ORB, on(0.62, 0.1), [0.36 + 0.05 * (i % 3), 0.28, 0.28], "bone", {
        rot: [0, 0, -deg],
      }),
      lamp(on(0.64, 0.24), 0.09),
    ],
    0.62,
  ),
];

/** A fish of the deep, seen down its throat: needle teeth that lean in over the
 * eye, ragged fins, and one light on a stalk. Outline: a toothed ring with a lure. */
const ANGLER: readonly PartDef[] = [
  ...heart("maw", 1.5),
  ...around(18, (deg, on, i) => [
    part(ORB, on(1.0, -0.16), [0.4, 0.3, 0.36], i % 2 ? "sinew" : "carapace", {
      rot: [0, 0, -deg],
    }),
  ]),
  // The fins.
  ...around(5, (deg, on, i) => [
    horn(
      on(1.02, -0.3, 30),
      deg + 62,
      [0.95 + 0.14 * (i % 2), 0.56, 52],
      "carapace",
      { tip: "sinew", flat: 0.25 },
    ),
  ]),
  // The lure, over the top lip. It nods.
  ...[
    horn([0.1, -0.98, 0.1], 196, [1.5, 0.15, 150], "sinew", { lift: 0.4 }),
    part(ORB, [-0.78, -1.34, 0.5], [0.34, 0.34, 0.32], "acid"),
    part(ORB, [-0.66, -1.44, 0.44], [0.2, 0.2, 0.2], "carapace"),
  ].map((p) => ({ ...p, rig: rig([0.1, -0.98, 0], 0, 0.06, "hinge") })),
  ...shares(
    (deg, on, i) => [
      horn(on(1.0, 0.12, -13), deg + 172, [0.5, 0.12, 14], "fang", {
        lift: 0.2,
      }),
      horn(
        on(1.02, 0.1, 1),
        deg + 184,
        [0.62 - 0.1 * (i % 2), 0.13, -10],
        "fang",
        { lift: 0.24 },
      ),
      horn(on(1.0, 0.12, 14), deg + 192, [0.44, 0.11, -16], "fang", {
        lift: 0.2,
      }),
      lamp(on(1.12, 0.04), 0.1),
    ],
    1,
  ),
];

/** A stepped altar with six horns, and eight eggs laid round the eye. Outline: a
 * hexagon with a horn at each corner. */
const ALTAR: readonly PartDef[] = [
  part(HEX(0.9), [0, 0, -0.42], [2.3, 0.3, 2.3], "carapace", {
    rot: [90, 0, 0],
  }),
  part(HEX(0.9), [0, 0, -0.2], [1.8, 0.26, 1.8], "bone", { rot: [90, 0, 0] }),
  ...heart("sinew", 1.1),
  ...around(6, (deg, on) => [
    part(HEX(0.7), on(1.08, -0.16), [0.3, 0.3, 0.34], "bone", {
      rot: [0, 0, -deg],
    }),
    horn(on(1.1, 0, 0), deg - 18, [0.66, 0.2, 44], "fang", { lift: 0.3 }),
    // Blood gutters, from the eye to each horn.
    part(HEX(1), on(0.78, -0.06), [0.08, 0.5, 0.06], "maw", {
      rot: [0, 0, -deg],
    }),
  ]),
  ...shares((deg, on, i) => {
    const big = 0.36 + 0.07 * ((i * 3) % 3);
    return [
      part(ORB, on(0.72, 0.04), [big, big * 1.2, big], "pallor", {
        rot: [0, 0, -deg],
      }),
      // What is in it shows through the skin.
      lamp(on(0.74, 0.04 + big * 0.42), big * 0.42),
      horn(on(0.66, -0.1, 12), deg + 70, [0.46, 0.09, 60], "sinew"),
    ];
  }, 0.72),
];

/** Cords that coil into one navel, from eight sides. Bone rings clamp them.
 * Outline: a whirlpool. */
const CORDS: readonly PartDef[] = [
  ...heart("sinew", 1.2),
  ...around(8, (deg, on, i) => [
    {
      ...horn(
        on(0.5, -0.12),
        deg + 52,
        [1.75 + 0.3 * (i % 2), 0.36, 96],
        i % 2 ? "pallor" : "liver",
        { tip: "sinew", lift: -0.14 },
      ),
      rig: rig(on(0.5, 0), i * 0.8, 0.05),
    },
  ]),
  ...shares(
    (deg, on, i) => [
      part(HEX(0.96), on(0.9, 0, 26), [0.48, 0.16, 0.46], "bone", {
        rot: [0, 0, -deg - 92],
      }),
      horn(
        on(1.06, 0.06, 26),
        deg + 34,
        [0.3 + 0.06 * (i % 2), 0.12, 20],
        "fang",
      ),
      lamp(on(0.86, 0.22, 26), 0.11),
    ],
    0.9,
  ),
];

export const FORTS = {
  picket: PICKET,
  ossuary: OSSUARY,
  hand: HAND,
  angler: ANGLER,
  altar: ALTAR,
  cords: CORDS,
} as const satisfies Record<string, readonly PartDef[]>;
export type FortBody = keyof typeof FORTS;
