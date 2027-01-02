// The structures of the arena and the enemy bases of the stages, in the same part
// grammar as the hulls. base.wgsl shades and moves them.
//
// Conventions: seen from above, +Z toward the viewer. One unit is the radius the
// world gives the thing (BASE_RADIUS, CENTER_PAD.r, the `r` of a pad).
// `eye` marks a base's living core and `ichor` the star; both are drawn by the
// shader. `acid` marks a lamp, which takes the instance colour.

import { HEX, horn, ORB, type PartDef, part, type RigDef } from "./catalog";

const TURN = Math.PI * 2;

/** `n` copies of a group of parts, spread round the middle. `at` gets the
 * angle clockwise from up, in degrees, and a point maker for that angle. */
const around = (
  n: number,
  make: (
    deg: number,
    on: (r: number, z: number, off?: number) => [number, number, number],
    i: number,
  ) => PartDef[],
): PartDef[] =>
  Array.from({ length: n }, (_, i) => {
    const deg = (i * 360) / n;
    const on = (r: number, z: number, off = 0): [number, number, number] => {
      const a = (i / n + off / 360) * TURN;
      return [Math.sin(a) * r, Math.cos(a) * r, z];
    };
    return make(deg, on, i);
  }).flat();

/** How many armour plates a base wears. Each is one share of its health. */
export const BASE_PLATES = 8;
/** The order they break off in: never two neighbours in a row. */
const BREAKS = [0, 3, 6, 1, 4, 7, 2, 5];

/** base.wgsl reads this from `lag`. The first three say how the center pad's forms
 * move a part. A `hinge` turns as one piece by `grip`, and does not bend. */
const MORPHS = { still: 0, tusk: 1, stone: 2, hinge: 3 } as const;

const rig = (
  pivot: readonly [number, number, number],
  phase: number,
  swing = 0,
  morph: keyof typeof MORPHS = "still",
  grip = 0,
): RigDef => ({
  kind: "limb",
  pivot: [pivot[0], pivot[1]],
  length: 1,
  phase,
  swing,
  grip,
  lag: MORPHS[morph],
});

/** A part that opens as a ship comes near and closes on one that is held: it
 * turns back by half of `grip`, in radians, and then forward by all of it. */
const clasp = (
  def: PartDef,
  root: readonly [number, number, number],
  grip: number,
  phase: number,
  swing = 0.03,
): PartDef => ({ ...def, rig: rig(root, phase, swing, "hinge", grip) });

/** A fortress grown round one eye: a hooked claw at each quarter, and a ring of
 * bone plates that break off one by one as the base loses integrity. */
const KEEP: readonly PartDef[] = [
  part(ORB, [0, 0, -0.16], [1.36, 1.36, 0.6], "carapace"),
  part(ORB, [0, 0, 0.1], [0.78, 0.78, 0.66], "eye"),
  ...around(4, (deg, on) => [
    {
      ...horn(on(0.52, -0.1, 22), deg + 4, [0.98, 0.3, 78], "carapace", {
        tip: "fang",
        lift: 0.1,
      }),
      rig: rig(on(0.52, 0, 22), deg / 57, 0.07),
    },
    // Lids of the eye: short fangs that close over it.
    horn(on(0.62, 0.1, 22), deg + 202, [0.36, 0.17, 24], "fang", { lift: 0.3 }),
  ]),
  ...around(BASE_PLATES, (deg, on, i) => {
    const plate = rig(on(0.8, 0), 1 + BREAKS[i]);
    const rot: [number, number, number] = [0, 0, -deg];
    return [
      {
        ...part(HEX(0.72), on(0.79, 0.04), [0.58, 0.32, 0.28], "bone", { rot }),
        rig: plate,
      },
      {
        ...part(ORB, on(0.8, 0.17), [0.2, 0.09, 0.08], "acid", { rot }),
        rig: plate,
      },
    ];
  }),
];

/** The keep of a team, in its harbour: four piers stand off it at the quarters
 * between the claws, each with a lamp to steer by and a long arm that reaches in
 * to hold a ship of its own side. A rib joins each pier to the next, and breaks
 * with the plates. Only the keep is solid. */
export const HOME_PARTS: readonly PartDef[] = [
  ...KEEP,
  ...around(4, (deg, on, i) => [
    // The pier: a foot on the keep, a spine, and the head that carries the arm.
    part(HEX(0.7), on(1.16, -0.3), [0.3, 0.72, 0.26], "carapace", {
      rot: [0, 0, -deg],
    }),
    part(HEX(0.5), on(1.52, -0.22), [0.42, 0.34, 0.34], "bone", {
      rot: [0, 0, -deg],
    }),
    part(ORB, on(1.55, -0.02), [0.22, 0.22, 0.2], "carapace"),
    part(ORB, on(1.72, -0.08), [0.13, 0.13, 0.12], "acid"),
    horn(on(1.62, -0.2, 5), deg + 24, [0.44, 0.13, 30], "fang"),
    horn(on(1.62, -0.2, -5), deg - 24, [0.44, 0.13, -30], "fang"),
    clasp(
      horn(on(1.5, 0.02, 3), deg + 118, [1.12, 0.17, 74], "bone", {
        tip: "fang",
        lift: 0.16,
      }),
      on(1.5, 0, 3),
      0.3,
      i,
    ),
    // The rib to the next pier. Each goes with every second share of the damage.
    {
      ...horn(on(1.56, -0.26, 14), deg + 104, [1.72, 0.13, 62], "carapace", {
        tip: "sinew",
      }),
      rig: rig(on(1.56, 0, 45), 2 + 2 * i),
    },
  ]),
];

/** A rib cage laid open round the flesh that the floor shows (overlay.wgsl
 * `healPad`). The ribs lie along the rim, stand out as a ship comes near, and
 * fold in over the one that rests there. */
export const HEAL_PARTS: readonly PartDef[] = [
  ...around(18, (deg, on, i) => [
    part(
      ORB,
      on(0.88, -0.16 - 0.05 * (i % 2)),
      [0.27, 0.2 + 0.03 * (i % 3), 0.26],
      "bone",
      { rot: [0, 0, -deg] },
    ),
  ]),
  ...around(6, (deg, on, i) => [
    part(ORB, on(0.92, 0, 4), [0.2, 0.2, 0.24], "carapace"),
    part(ORB, on(1.02, 0.04, 4), [0.09, 0.09, 0.09], "acid"),
    clasp(
      horn(on(0.92, 0.04, 4), deg + 112, [0.74, 0.115, 58], "bone", {
        tip: "fang",
        lift: 0.14,
      }),
      on(0.92, 0, 4),
      1.0,
      i * 1.3,
    ),
  ]),
];

/** Seven stones round the mouth of a portal, on the old ring that overlay.wgsl
 * `portalStone` draws. They lean out as a ship comes near and snap shut behind
 * one that goes through. */
export const PORTAL_PARTS: readonly PartDef[] = around(7, (deg, on, i) => {
  const tall = 0.52 + 0.09 * ((i * 3) % 4);
  const root = on(1.72, 0);
  const rot: [number, number, number] = [0, 0, 180 - deg];
  return [
    part(HEX(0.8), on(1.72, -0.24), [0.4, 0.3, 0.3], "sinew", { rot }),
    clasp(
      part(
        HEX(0.34),
        on(1.72 - tall / 3, -0.02),
        [0.32, tall, 0.3],
        "carapace",
        {
          rot,
        },
      ),
      root,
      0.5,
      i * 0.9,
    ),
    clasp(
      horn(on(1.72 - tall / 2, 0.06), deg + 180, [0.5, 0.11, 34], "fang"),
      root,
      0.5,
      i * 0.9,
    ),
    part(ORB, on(1.78, 0), [0.12, 0.12, 0.12], "acid"),
  ];
});

/** An old star held in three great tusks. It is what the whole arena orbits,
 * and its solid core is CENTER_PAD_RADIUS / CENTER_PAD.r across. The tusks lie
 * low, because ships park over them. base.wgsl morphs it through one form per
 * resource: a cluster of iridescent globes between open tusks (health), a
 * three-lobed burning eye gripped tight (fuel), and a shining trapezohedron in
 * a closed ring of shards (shield). */
export const PAD_PARTS: readonly PartDef[] = [
  part(ORB, [0, 0, 0], [0.72, 0.72, 0.72], "ichor"),
  ...around(3, (deg, on) => [
    {
      ...horn(on(0.72, -0.42), deg + 96, [1.42, 0.2, 108], "bone", {
        tip: "fang",
      }),
      rig: rig(on(0.72, 0), deg / 57, 0.03, "tusk"),
    },
    part(ORB, on(0.71, -0.42, -2), [0.26, 0.2, 0.2], "carapace", {
      rot: [0, 0, -deg],
    }),
    part(ORB, on(0.71, -0.32, -2), [0.09, 0.09, 0.06], "acid"),
    // A thin rib from each knuckle to the star.
    horn(on(0.66, -0.4, -2), deg + 176, [0.32, 0.07, -20], "sinew"),
  ]),
  // Hour stones between the tusks and the ward.
  ...around(12, (deg, on) => [
    {
      ...part(HEX(0.55), on(0.9, -0.4), [0.07, 0.1, 0.07], "carapace", {
        rot: [0, 0, -deg],
      }),
      rig: rig(on(0.9, 0), 0, 0, "stone"),
    },
  ]),
];

export const STATIONS = {
  home: HOME_PARTS,
  center: PAD_PARTS,
  heal: HEAL_PARTS,
  portal: PORTAL_PARTS,
  keep: KEEP,
} as const satisfies Record<string, readonly PartDef[]>;
export type StationBody = keyof typeof STATIONS;
export const STATION_IDS = Object.keys(STATIONS) as readonly StationBody[];
