// Horror catalog: the hulls only hostiles fly on authored stages. Player hulls
// are machines grown over with bone; these are animals. They share the part
// grammar in hull/catalog.ts but break its rules on purpose: many eyes, no
// engines, radial and chiral bodies.
//
// The body announces the attack. A ten-way ring shooter wears ten petals, a
// spiral shooter is a pinwheel, a cross shooter has four mouths.

import type {
  ArticulationDef,
  PaletteKey,
  PartDef,
  PrimDef,
  RigDef,
} from "./catalog";

const RAD = Math.PI / 180;
const ORB: PrimDef = { kind: "orb" };
const HEX = (taper: number): PrimDef => ({ kind: "hex", taper });
const SLAB = (tx: number, tz: number, bevel = 0): PrimDef => ({
  kind: "slab",
  tx,
  tz,
  bevel,
});

type Extra = Pick<PartDef, "mirror" | "minLevel" | "maxLevel">;

/** Headings are degrees clockwise from the nose (+Y), so 180 trails aft. */
interface Limb extends Extra {
  at: readonly [number, number, number];
  heading: number;
  /** Heading change per joint: what makes a limb coil instead of point. */
  curl: number;
  joints: number;
  length: number;
  width: number;
  /** Rise toward the viewer per joint. */
  lift?: number;
  color: PaletteKey;
  /** Radians the tip swings either way. */
  swing?: number;
  /** Place in the cycle. Set it to run a wave down a row of limbs. */
  phase?: number;
  /** Depth against width: under 0.5 it is a fin or a wing blade. */
  flat?: number;
  /** Mirrored pair moves in step: wings and legs, not tentacles. */
  paired?: boolean;
  /** Colour of the end: a claw, sucker or lure. */
  tip?: PaletteKey;
}

/** A tentacle rooted at `at`. Its root and curl decide how it moves. */
const limb = (l: Limb): PartDef[] => {
  const { at, heading, joints, length, color, tip } = l;
  const curl = l.curl * joints * RAD;
  const part: PartDef = {
    prim: {
      kind: "tube",
      length: length * 1.08,
      width: l.width * 1.12,
      curl,
      lift: (l.lift ?? 0) * joints,
      from: 0,
      to: 1,
    },
    scale: [1, 1, l.flat ?? 1],
    rot: [0, 0, 0 - heading * RAD],
    pos: [at[0], at[1], at[2]],
    color,
    ...(tip ? { tip } : {}),
    rig: {
      kind: "limb",
      pivot: [at[0], at[1]],
      length,
      // Irrational steps: no two limbs of one body share a beat.
      phase: l.phase ?? (heading * 0.0618 + at[1] * 2.7) % (Math.PI * 2),
      swing: l.swing ?? 0.42,
      // Coil further the way it already curls.
      grip: (curl > 0 ? -1 : 1) * (0.6 + ((Math.abs(heading) * 0.031) % 0.5)),
      lag: 2.6,
      ...(l.paired ? {} : { stagger: 1.3 }),
    },
    ...extra(l),
  };
  return [part];
};

// Absent keys stay absent, so recipes survive a JSON round-trip verbatim.
const extra = (e: Extra): Extra => ({
  ...(e.mirror ? { mirror: true } : {}),
  ...(e.minLevel ? { minLevel: e.minLevel } : {}),
  ...(e.maxLevel ? { maxLevel: e.maxLevel } : {}),
});

const orb = (
  pos: PartDef["pos"],
  scale: PartDef["scale"],
  color: PaletteKey,
  e: Extra = {},
): PartDef => ({ prim: ORB, scale, pos, color, ...extra(e) });

/** Repeat a build around the body's vertical axis. */
const radial = (
  n: number,
  from: number,
  build: (heading: number, i: number) => PartDef[],
): PartDef[] =>
  Array.from({ length: n }, (_, i) => build(from + (360 / n) * i, i)).flat();

const spokeRig = (
  a: number,
  r: number,
  length: number,
  o: { cy?: number; beat?: number; bite?: number; phase?: number },
): RigDef => {
  // A tooth is rooted in the rim and a blade at the body.
  const root = o.bite ? r + length : r;
  return {
    kind: o.bite ? "jaw" : "limb",
    pivot: [Math.sin(a) * root, (o.cy ?? 0) + Math.cos(a) * root],
    length,
    phase: o.phase ?? 0,
    ...(o.beat ? { swing: o.beat, grip: o.beat * 1.6 } : {}),
    ...(o.bite ? { grip: o.bite } : {}),
  };
};

/** One part lying along `heading`, its base `r` out from (cx, cy). */
const spoke = (
  prim: PrimDef,
  scale: PartDef["scale"],
  heading: number,
  r: number,
  color: PaletteKey,
  o: {
    cy?: number;
    z?: number;
    pitch?: number;
    inward?: boolean;
    /** Radians a blade beats about its base; pairs stay in step. */
    beat?: number;
    /** Share of its length a tooth closes; needs `inward`. */
    bite?: number;
    phase?: number;
  } & Extra = {},
): PartDef => {
  const a = heading * RAD;
  const mid = r + scale[1] / 2;
  return {
    prim,
    scale,
    rot: [(o.pitch ?? 0) * RAD, 0, (o.inward ? Math.PI : 0) - a],
    pos: [Math.sin(a) * mid, (o.cy ?? 0) + Math.cos(a) * mid, o.z ?? 0],
    color,
    ...(o.beat || o.bite ? { rig: spokeRig(a, r, scale[1], o) } : {}),
    ...extra(o),
  };
};

/** A hooked tooth rooted `r` out on a mouth's rim, pointing at its centre. */
const tooth = (
  h: number,
  r: number,
  z: number,
  length: number,
  width: number,
  bite: number,
  phase: number,
): PartDef => {
  const x = Math.sin(h * RAD) * r;
  const y = Math.cos(h * RAD) * r;
  // Uneven on purpose: a perfect ring of teeth looks machined.
  const grown = 0.75 + ((h * 0.37) % 0.5);
  return {
    prim: {
      kind: "tube",
      length: length * grown,
      width: width * 1.15,
      curl: 0.5,
      lift: 0.1,
      from: 0,
      to: 1,
    },
    scale: [1, 1, 1],
    rot: [0, 0, Math.PI - h * RAD],
    pos: [x, y, z],
    color: "bone",
    tip: "fang",
    rig: { kind: "jaw", pivot: [x, y], length, phase, grip: bite },
  };
};

type Pupil = "round" | "slit" | "bar";
const PUPILS: readonly Pupil[] = ["round", "slit", "bar"];

/** An eye sunk in flesh. ship.wgsl draws iris, pupil and lids on the ball.
 * Never the magenta of the enemy bolts, so a glare cannot pass for a shot. */
const eye = (
  x: number,
  y: number,
  z: number,
  r: number,
  e: Extra & { pupil?: Pupil; iris?: PaletteKey } = {},
): PartDef[] => [
  orb([x, y, z - r * 0.42], [r * 1.75, r * 1.6, r * 1.1], "flesh", e),
  {
    ...orb([x, y, z], [r * 1.12, r * 1.12, r * 0.8], e.iris ?? "ichor", e),
    rig: {
      kind: "eye",
      pivot: [x, y],
      length: r * 0.56,
      phase: Math.abs(x * 3.7 + y * 5.3),
      lag: PUPILS.indexOf(e.pupil ?? "slit"),
      stagger: 0.9,
    },
  },
];

/** A hole. The shader sinks it, since a convex mesh cannot. */
const throat = (x: number, y: number, z: number, r: number): PartDef => ({
  ...orb([x, y, z], [r * 2, r * 2, r * 0.7], "maw"),
  rig: { kind: "throat", pivot: [x, y], length: r, phase: 0 },
});

// --- the swarm ------------------------------------------------------------------

/** Mite: a drifting eye that grew a tail and two sickles. */
const MITE: PartDef[] = [
  orb([0, 0.42, 0], [0.82, 0.78, 0.6], "flesh"),
  ...eye(0, 0.5, 0.3, 0.36),
  ...limb({
    at: [0.3, 0.56, 0],
    heading: 50,
    curl: -34,
    joints: 4,
    length: 0.95,
    width: 0.2,
    color: "carapace",
    tip: "fang",
    mirror: true,
  }),
  ...limb({
    at: [0, 0.12, 0],
    heading: 180,
    curl: 0,
    joints: 6,
    length: 1.25,
    width: 0.34,
    color: "flesh",
    tip: "ichor",
  }),
  ...limb({
    at: [0.24, 0.16, 0],
    heading: 145,
    curl: 12,
    joints: 4,
    length: 0.75,
    width: 0.15,
    color: "sinew",
    mirror: true,
  }),
];

/** Gaunt: a flayed jaw on a spine. Three-round burst from three mandibles. */
const GAUNT: PartDef[] = [
  orb([0, 0.14, 0], [0.62, 0.62, 0.46], "bone"),
  orb([0, 0.42, 0.03], [0.4, 0.74, 0.36], "bone"),
  orb([0, 0.68, -0.05], [0.34, 0.5, 0.24], "maw"),
  ...limb({
    at: [0.2, 0.08, 0.06],
    heading: 128,
    curl: -30,
    joints: 4,
    length: 0.7,
    width: 0.2,
    color: "bone",
    tip: "fang",
    swing: 0.06,
    paired: true,
    mirror: true,
  }),
  ...limb({
    at: [0.13, 0.36, 0.0],
    heading: 22,
    curl: -12,
    joints: 4,
    length: 0.85,
    width: 0.2,
    color: "bone",
    tip: "fang",
    mirror: true,
  }),
  spoke(HEX(0.06), [0.13, 0.72, 0.13], 0, 0.42, "ichor", { z: 0.04 }),
  ...eye(0.16, 0.22, 0.2, 0.13, { mirror: true }),
  {
    prim: SLAB(0.3, 0.6, 0.1),
    scale: [0.22, 1.2, 0.26],
    rot: [180 * RAD, 0, 0],
    pos: [0, -0.6, 0],
    color: "sinew",
    seg: 6,
  },
  ...[0, 1, 2].flatMap((i) =>
    limb({
      at: [0.02, -0.12 - i * 0.26, 0.04],
      heading: 95 + i * 12,
      curl: 22,
      joints: 3,
      length: 0.66 - i * 0.1,
      width: 0.12,
      color: "bone",
      tip: "fang",
      mirror: true,
    }),
  ),
];

/** Fanshell: a scalloped shield with five breathing siphons, one per bolt. */
const FANSHELL: PartDef[] = [
  // Two overlapping rows of petals; the beat runs round the fan.
  ...radial(9, 0, (_, i) =>
    limb({
      at: [0, 0.12, i % 2 ? -0.06 : 0],
      heading: 100 + i * 20,
      curl: (i - 4) * 2.2,
      joints: 4,
      length: i % 2 ? 1.16 : 1.0,
      width: i % 2 ? 0.4 : 0.52,
      flat: 0.36,
      color: i % 2 ? "carapace" : "bone",
      tip: i % 2 ? "ichor" : "flesh",
      swing: 0.12,
      phase: 0 - i * 0.5,
    }),
  ),
  orb([0, 0.12, 0.08], [0.85, 0.6, 0.5], "flesh"),
  ...[-64, -32, 0, 32, 64].flatMap((h, i) =>
    limb({
      at: [Math.sin(h * RAD) * 0.24, 0.2 + Math.cos(h * RAD) * 0.2, 0.06],
      heading: h,
      curl: h / 11,
      joints: 5,
      length: 0.78,
      width: 0.25,
      color: "flesh",
      tip: "ichor",
      swing: 0.3,
      phase: i * 0.8,
    }),
  ),
  ...eye(0, 0.16, 0.34, 0.24),
  ...limb({
    at: [0.22, -0.35, 0],
    heading: 165,
    curl: 10,
    joints: 5,
    length: 0.75,
    width: 0.14,
    color: "sinew",
    mirror: true,
  }),
];

const LEADING_WING: RigDef = {
  kind: "limb",
  pivot: [0.06, 0.4],
  length: 1.5,
  phase: 0,
  swing: 0.26,
  grip: -1.02, // these three match what `limb` gives the wing itself
  lag: 2.6,
};

/** Mantle: a ray that sweeps the corridor under two torn wings. */
const MANTLE: PartDef[] = [
  orb([0, 0.16, 0.02], [0.56, 1.16, 0.4], "flesh"),
  orb([0, 0.5, 0.05], [0.5, 0.5, 0.36], "carapace"),
  ...[0, 1, 2, 3].flatMap((i) =>
    limb({
      at: [0.06, 0.4 - i * 0.16, 0.02 - i * 0.03],
      heading: 62 + i * 17,
      curl: 20 - i * 2,
      joints: 4,
      length: 1.5 - i * 0.2,
      width: 0.52 - i * 0.05,
      flat: 0.3,
      color: i % 2 ? "carapace" : "flesh",
      tip: i % 2 ? "sinew" : "fang",
      swing: 0.26,
      phase: 0 - i * 0.8,
      paired: true,
      mirror: true,
    }),
  ),
  // Lures riding the leading wing.
  ...[0, 1, 2].map(
    (i): PartDef => ({
      ...orb(
        [0.36 + i * 0.2, 0.58 + i * 0.02 - i * i * 0.03, 0.12],
        [0.1, 0.1, 0.08],
        "ichor",
      ),
      mirror: true,
      rig: LEADING_WING,
    }),
  ),
  ...limb({
    at: [0.18, 0.66, 0],
    heading: 12,
    curl: -20,
    joints: 3,
    length: 0.45,
    width: 0.16,
    color: "carapace",
    tip: "fang",
    mirror: true,
  }),
  ...eye(0.17, 0.5, 0.17, 0.14, { mirror: true }),
  ...limb({
    at: [0, -0.25, 0],
    heading: 180,
    curl: 0,
    joints: 7,
    length: 0.95,
    width: 0.2,
    color: "sinew",
    tip: "fang",
  }),
];

/** Bloom: ten petals round a throat of teeth. Each petal aims one ring bolt. */
const BLOOM: PartDef[] = [
  ...radial(10, 18, (h, i) =>
    limb({
      at: [Math.sin(h * RAD) * 0.34, Math.cos(h * RAD) * 0.34, 0],
      heading: h,
      curl: i % 2 ? 9 : -9,
      joints: 5,
      length: i % 2 ? 0.95 : 0.74,
      width: 0.3,
      color: i % 2 ? "flesh" : "carapace",
      tip: "ichor",
      phase: i * 1.26,
    }),
  ),
  ...radial(10, 0, (h, i) => [
    spoke(SLAB(0.2, 0.3, 0.1), [0.3, 0.42, 0.18], h, 0.3, "carapace", {
      z: 0.1,
      pitch: 22,
      beat: 0.14,
      phase: i * 0.63,
    }),
  ]),
  throat(0, 0, 0.1, 0.42),
  ...radial(12, 15, (h) => [
    tooth(h, 0.2 + 0.24, 0.28, 0.24, 0.1, 0.45, h * RAD * 2),
  ]),
  ...eye(0, 0, 0.32, 0.3, { pupil: "round" }),
];

/** Whorl: a chiral pinwheel. The only body with no mirror plane. */
const WHORL: PartDef[] = [
  ...radial(4, 20, (h) => [
    ...limb({
      at: [Math.sin(h * RAD) * 0.2, Math.cos(h * RAD) * 0.2, 0],
      heading: h,
      curl: 27,
      joints: 7,
      length: 1.45,
      width: 0.42,
      color: "flesh",
      tip: "ichor",
    }),
    spoke(SLAB(0.1, 0.3, 0.08), [0.24, 0.58, 0.2], h + 14, 0.24, "carapace", {
      z: 0.14,
    }),
  ]),
  orb([0, 0, 0.06], [0.72, 0.72, 0.56], "carapace"),
  ...radial(4, 65, (h) =>
    eye(Math.sin(h * RAD) * 0.2, Math.cos(h * RAD) * 0.2, 0.3, 0.17),
  ),
];

/** Cairn: four fused skulls, four mouths, one cross of fire. */
const CAIRN: PartDef[] = [
  orb([0, 0, 0], [1.02, 1.02, 0.7], "carapace"),
  // Four mouths on stalks, one for each arm of the cross it fires.
  ...radial(4, 0, (h) => {
    const at = (d: number) => [Math.sin(h * RAD) * d, Math.cos(h * RAD) * d];
    const [nx, ny] = at(0.5);
    const [mx, my] = at(0.84);
    return [
      orb([nx, ny, 0], [0.5, 0.5, 0.5], "bone"),
      orb([mx, my, 0.02], [0.62, 0.62, 0.5], "flesh"),
      throat(mx, my, 0.2, 0.22),
      ...[-72, -26, 26, 72].flatMap((d) =>
        limb({
          at: [
            mx + Math.sin((h + d) * RAD) * 0.24,
            my + Math.cos((h + d) * RAD) * 0.24,
            0.16,
          ],
          heading: h + d * 0.7,
          curl: d > 0 ? -14 : 14,
          joints: 3,
          length: 0.36,
          width: 0.11,
          color: "bone",
          tip: "fang",
          swing: 0.16,
        }),
      ),
    ];
  }),
  ...radial(4, 45, (h) =>
    limb({
      at: [Math.sin(h * RAD) * 0.4, Math.cos(h * RAD) * 0.4, 0],
      heading: h - 25,
      curl: 18,
      joints: 4,
      length: 0.62,
      width: 0.22,
      color: "flesh",
    }),
  ),
  ...eye(0, 0, 0.36, 0.34),
];

/** Gullet: a mouth that learned to fly. Buckshot leaves between the teeth. */
const GULLET: PartDef[] = [
  orb([0, 0.02, -0.04], [1.12, 1.2, 0.62], "flesh"),
  throat(0, 0.34, 0.2, 0.4),
  ...[-75, -50, -25, 0, 25, 50, 75].map((h, i) =>
    spoke(SLAB(0.04, 0.04), [0.17, 0.52, 0.17], h, 0.36, "fang", {
      cy: 0.26,
      z: 0.14,
      beat: 0.3,
      phase: i * 0.7,
    }),
  ),
  ...[0, 1, 2].flatMap((i) =>
    eye(0.2 + i * 0.13, -0.12 - i * 0.14, 0.27 - i * 0.05, 0.16 - i * 0.025, {
      mirror: true,
    }),
  ),
  ...[0, 1].flatMap((i) =>
    limb({
      at: [0.15 + i * 0.24, -0.4, 0],
      heading: 172 - i * 25,
      curl: 9 + i * 8,
      joints: 5,
      length: 0.8,
      width: 0.2,
      color: "flesh",
      tip: "carapace",
      mirror: true,
    }),
  ),
];

/** Leech: a segmented serpent that dives mouth first. */
const LEECH: PartDef[] = [
  ...Array.from({ length: 8 }, (_, i) => {
    const w = 0.6 - i * 0.055;
    const y = 0.62 - i * 0.23;
    return [
      orb([0, y, 0], [w, 0.36, w * 0.8], i % 2 ? "flesh" : "carapace"),
      ...limb({
        at: [w * 0.36, y, 0],
        heading: 96 + i * 7,
        curl: 13,
        joints: 4,
        length: 0.5 - i * 0.03,
        width: 0.13,
        color: "bone",
        mirror: true,
        paired: true,
        phase: 0 - i * 0.8,
      }),
      orb([0, y, w * 0.38], [0.11, 0.15, 0.1], "ichor"),
    ];
  }).flat(),
  orb([0, 0.84, 0.02], [0.78, 0.5, 0.6], "flesh"),
  orb([0, 0.98, 0.08], [0.52, 0.34, 0.46], "maw"),
  ...[-60, -36, -12, 12, 36, 60].map((h, i) =>
    spoke(SLAB(0.05, 0.05), [0.11, 0.3, 0.11], h, 0.16, "fang", {
      cy: 0.86,
      z: 0.1,
      beat: 0.35,
      phase: i * 0.9,
    }),
  ),
  ...eye(0.22, 0.72, 0.24, 0.16, { mirror: true }),
];

/** Seer: a brain adrift under a crown of stalked eyes. */
const SEER: PartDef[] = [
  orb([0.2, 0.1, 0.06], [0.68, 0.96, 0.62], "flesh", { mirror: true }),
  {
    prim: SLAB(0.5, 0.4, 0.1),
    scale: [0.12, 0.86, 0.2],
    pos: [0, 0.08, 0.3],
    color: "maw",
  },
  ...[20, 62].flatMap((h, i) => {
    const a = h * RAD;
    return [
      ...limb({
        at: [Math.sin(a) * 0.38, 0.12 + Math.cos(a) * 0.38, 0.05],
        heading: h,
        curl: 6,
        joints: 3,
        length: 0.45,
        width: 0.17,
        color: "sinew",
        mirror: true,
      }),
      ...eye(
        Math.sin(a) * 0.86 + i * 0.06,
        0.1 + Math.cos(a) * 0.84,
        0.1,
        0.19,
        { mirror: true },
      ),
    ];
  }),
  ...[0, 1, 2].flatMap((i) =>
    limb({
      at: [0.08 + i * 0.16, -0.26, 0],
      heading: 178 - i * 14,
      curl: i * 5,
      joints: 6,
      length: 0.95 - i * 0.12,
      width: 0.14,
      color: "flesh",
      tip: "ichor",
      mirror: true,
    }),
  ),
];

// --- the great ones -------------------------------------------------------------
// Bosses mutate: minLevel 3 and 5 parts erupt as the fight reaches its middle
// and last third (StageBoss form, world/stage.ts).

/** Seraph: six ragged wings folded round a lidless eye. */
const SERAPH: PartDef[] = [
  ...[24, 76, 124].flatMap((h, i) =>
    [0, 1, 2, 3].flatMap((k) =>
      limb({
        at: [
          0.12 + k * 0.03,
          0.16 - i * 0.16 - k * 0.03,
          0.1 - i * 0.06 - k * 0.03,
        ],
        heading: h + k * 12,
        curl: 13 - k * 2,
        joints: 6,
        length: 1.42 - i * 0.16 - k * 0.24,
        width: 0.21 - k * 0.025,
        color: k % 2 ? "carapace" : "bone",
        mirror: true,
        paired: true,
        swing: 0.2,
        phase: 0 - i * 0.9 - k * 0.45,
      }),
    ),
  ),
  orb([0, 0.12, 0.06], [0.5, 0.56, 0.46], "flesh"),
  orb([0, -0.16, 0.02], [0.4, 0.5, 0.38], "flesh"),
  orb([0, -0.42, 0], [0.26, 0.44, 0.26], "sinew"),
  ...eye(0, 0.14, 0.3, 0.32, { iris: "fang" }),
  ...[0, 1, 2].flatMap((i) =>
    limb({
      at: [0.04 + i * 0.07, -0.38 + i * 0.04, 0.02],
      heading: 182 - i * 9,
      curl: i % 2 ? 7 : -6,
      joints: 6,
      length: 1.15 - i * 0.2,
      width: 0.13,
      color: "sinew",
      mirror: true,
    }),
  ),
  // Second form: every wing opens an eye.
  ...[45, 95, 145].flatMap((h) =>
    eye(Math.sin(h * RAD) * 0.66, 0.05 + Math.cos(h * RAD) * 0.66, 0.16, 0.15, {
      mirror: true,
      minLevel: 3,
    }),
  ),
  // Last form: the wings catch fire along their longest feathers.
  ...[36, 64, 92, 120, 146].flatMap((h, i) =>
    limb({
      at: [0.14, 0.1 - i * 0.08, 0.14],
      heading: h,
      curl: 10,
      joints: 6,
      length: 1.4 - i * 0.11,
      width: 0.09,
      color: "ichor",
      mirror: true,
      paired: true,
      swing: 0.26,
      phase: 0.4 - i * 0.5,
      minLevel: 5,
    }),
  ),
];

/** Dreamer: the sleeper under the ice, face first, beard of arms. */
const DREAMER: PartDef[] = [
  orb([0, -0.3, 0], [1.24, 1.2, 0.86], "flesh"),
  // A heavy brow, and a beard of arms where a mouth should be.
  {
    ...orb([0.24, 0.06, 0.3], [0.5, 0.22, 0.36], "flesh"),
    rot: [0, 0, 24 * RAD],
    mirror: true,
  },
  ...[0, 1, 2, 3].flatMap((i) =>
    limb({
      at: [0.05 + i * 0.11, -0.4 + i * 0.03, 0.36 - i * 0.05],
      heading: 184 - i * 13,
      curl: i % 2 ? -9 : 11,
      joints: 6,
      length: 1.02 - i * 0.12,
      width: 0.21 - i * 0.015,
      color: i % 2 ? "carapace" : "flesh",
      mirror: true,
    }),
  ),
  ...[0, 1, 2].flatMap((i) =>
    limb({
      at: [0.08 + i * 0.17, 0.16 - i * 0.07, 0.08],
      heading: 6 + i * 20,
      curl: i % 2 ? 13 : -9,
      joints: 7,
      length: [0.86, 1.16, 0.74][i],
      width: [0.22, 0.2, 0.15][i],
      color: "flesh",
      tip: "fang",
      mirror: true,
    }),
  ),
  ...[0, 1, 2].flatMap((i) =>
    eye(0.21 + i * 0.16, -0.1 - i * 0.14, 0.42 - i * 0.07, 0.27 - i * 0.05, {
      mirror: true,
      pupil: "bar",
      iris: "acid",
    }),
  ),
  ...[0, 1, 2].flatMap((i) =>
    limb({
      at: [0.46, -0.34 - i * 0.2, 0],
      heading: 78 + i * 24,
      curl: -17,
      joints: 5,
      length: [1.0, 1.24, 1.08][i],
      width: [0.2, 0.22, 0.17][i],
      color: "carapace",
      tip: "fang",
      mirror: true,
    }),
  ),
  // Second form: the skull splits and light leaks out.
  ...[-9, 38].map(
    (h, i): PartDef => ({
      prim: SLAB(0.1, 0.4),
      scale: [0.08 - i * 0.035, 0.52 - i * 0.26, 0.1],
      rot: [0, 0, 0 - h * RAD],
      pos: [i * 0.09, 0.2 - i * 0.02, 0.46],
      color: "ichor",
      minLevel: 3,
    }),
  ),
  ...limb({
    at: [0.3, -0.7, 0.1],
    heading: 140,
    curl: 24,
    joints: 6,
    length: 0.95,
    width: 0.26,
    color: "flesh",
    tip: "ichor",
    mirror: true,
    minLevel: 3,
  }),
  // Last form: a crown of horns.
  ...[100, 125, 150].flatMap((h) =>
    limb({
      at: [Math.sin(h * RAD) * 0.46, -0.3 + Math.cos(h * RAD) * 0.46, 0.16],
      heading: h,
      curl: 15,
      joints: 4,
      length: 0.78,
      width: 0.24,
      lift: 0.05,
      color: "bone",
      tip: "fang",
      mirror: true,
      minLevel: 5,
    }),
  ),
];

/** Eyes set unevenly round the maelstrom's rim: [heading, size]. */
const rimEyes = (
  spots: readonly (readonly [number, number])[],
  minLevel?: number,
): PartDef[] =>
  spots.flatMap(([h, r]) =>
    eye(Math.sin(h * RAD) * 0.62, Math.cos(h * RAD) * 0.62, 0.3, r, {
      pupil: "round",
      ...(minLevel ? { minLevel } : {}),
    }),
  );

/** Maelstrom: a throat inside a throat, turning, with eyes grown on the lip. */
const MAELSTROM: PartDef[] = [
  ...radial(8, 22.5, (h, i) =>
    limb({
      at: [Math.sin(h * RAD) * 0.5, Math.cos(h * RAD) * 0.5, -0.04],
      heading: h,
      curl: i % 2 ? 20 : 12,
      joints: 6,
      length: [1.06, 0.7, 0.96, 0.82][i % 4],
      width: [0.3, 0.2, 0.26, 0.17][i % 4],
      color: i % 2 ? "flesh" : "carapace",
      tip: "fang",
    }),
  ),
  // The lip: swollen, uneven flesh.
  ...radial(13, 0, (h, i) => [
    orb(
      [Math.sin(h * RAD) * 0.56, Math.cos(h * RAD) * 0.56, 0.04],
      [0.4 + (i % 3) * 0.06, 0.4 + (i % 2) * 0.08, 0.5],
      i % 4 ? "flesh" : "carapace",
    ),
  ]),
  throat(0, 0, 0.12, 0.5),
  ...radial(16, 11, (h) => [
    tooth(h, 0.3 + 0.28, 0.3, 0.28, 0.12, 0.45, h * RAD * 2),
  ]),
  // A second gullet inside the first, chewing out of step.
  ...radial(9, 0, (h) => [
    tooth(h, 0.13 + 0.2, 0.3, 0.2, 0.1, 0.55, 2 - h * RAD),
  ]),
  ...rimEyes([
    [24, 0.3],
    [97, 0.17],
    [158, 0.23],
    [236, 0.15],
    [301, 0.2],
  ]),
  // Second form: more of them open.
  ...rimEyes(
    [
      [62, 0.14],
      [128, 0.18],
      [197, 0.21],
      [268, 0.16],
      [342, 0.19],
    ],
    3,
  ),
  // Last form: burning whips between the arms.
  ...radial(8, 0, (h) =>
    limb({
      at: [Math.sin(h * RAD) * 0.55, Math.cos(h * RAD) * 0.55, 0.04],
      heading: h,
      curl: -26,
      joints: 6,
      length: 1.05,
      width: 0.1,
      color: "ichor",
      minLevel: 5,
    }),
  ),
];

export const HORRORS = {
  mite: MITE,
  gaunt: GAUNT,
  fanshell: FANSHELL,
  mantle: MANTLE,
  bloom: BLOOM,
  whorl: WHORL,
  cairn: CAIRN,
  gullet: GULLET,
  leech: LEECH,
  seer: SEER,
  seraph: SERAPH,
  dreamer: DREAMER,
  maelstrom: MAELSTROM,
} as const satisfies Record<string, PartDef[]>;

export type HorrorId = keyof typeof HORRORS;
export const HORROR_IDS = Object.keys(HORRORS) as readonly HorrorId[];

/** Horrors that mutate across a fight; the rest have a single form. */
export const GREAT_HORRORS: readonly HorrorId[] = [
  "seraph",
  "dreamer",
  "maelstrom",
];

// Flesh moves more than plate. Radial bodies keep a small sway so the ring
// they announce stays legible.
const sway = (
  amp: number,
  speed: number,
  headStiff: number,
  spin?: number,
): ArticulationDef => ({
  amp,
  freq: 3.4,
  speed,
  headStiff,
  segLen: 0,
  ...(spin ? { spin } : {}),
});

export const HORROR_ARTICULATION: Record<HorrorId, ArticulationDef> = {
  mite: sway(0.2, 1.6, 0.3),
  gaunt: sway(0.12, 1.2, 0.1),
  fanshell: sway(0.06, 0.7, 0),
  mantle: sway(0.12, 0.9, 0.1),
  bloom: sway(0.05, 0.6, 0.6),
  whorl: sway(0.05, 0.8, 0.6, 0.7),
  cairn: sway(0.03, 0.4, 0.4),
  gullet: sway(0.12, 1.1, 0),
  leech: sway(0.22, 1.5, 0.7),
  seer: sway(0.14, 0.7, 0),
  seraph: sway(0.07, 0.5, 0.2),
  dreamer: sway(0.07, 0.4, 0),
  maelstrom: sway(0.06, 0.6, 0.6, 0.22),
};
