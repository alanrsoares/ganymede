// The arena's structures, in the same part grammar as the hulls: the team
// bases and the center pad. base.wgsl shades and moves them.
//
// Conventions: seen from above, +Y up the screen, +Z toward the viewer. One
// unit is the radius the world gives the thing (BASE_RADIUS, CENTER_PAD.r).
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

/** base.wgsl reads this from `lag`: how the center pad's forms move a part. */
const MORPHS = { still: 0, tusk: 1, stone: 2 } as const;

const rig = (
  pivot: readonly [number, number, number],
  phase: number,
  swing = 0,
  morph: keyof typeof MORPHS = "still",
): RigDef => ({
  kind: "limb",
  pivot: [pivot[0], pivot[1]],
  length: 1,
  phase,
  swing,
  lag: MORPHS[morph],
});

/** A fortress grown round one eye: a hooked claw at each quarter, and a ring of
 * bone plates that break off one by one as the base loses integrity. */
export const BASE_PARTS: readonly PartDef[] = [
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
