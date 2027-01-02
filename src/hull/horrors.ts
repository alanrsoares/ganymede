// Horror catalog: the hulls only hostiles fly on authored stages. Player hulls
// are machines grown over with bone; these are animals. They share the part
// grammar in hull/catalog.ts but break its rules on purpose: many eyes, no
// engines, radial and chiral bodies.
//
// The body announces the attack. A ten-way ring shooter wears ten petals, a
// spiral shooter is a pinwheel, a cross shooter has four mouths.

import {
  type Arm,
  between,
  bones,
  flesh,
  type HandLook,
  hand,
  hangOn,
  headingOf,
  type Moves,
  rigOf,
  type Spot,
  step,
  stick,
  talons,
} from "./anatomy";
import type {
  ArticulationDef,
  JointDef,
  PaletteKey,
  PartDef,
  PrimDef,
  RigDef,
  V3,
} from "./catalog";
import { alongHorn } from "./catalog";
import { type Axis, grown, type Rules } from "./lsystem";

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
  /** Teeth along the inside of the curl. Unset, a thick limb grows its own. */
  barbs?: number;
  /** Depth against width: under 0.5 it is a fin or a wing blade. */
  flat?: number;
  /** Mirrored pair moves in step: wings and legs, not tentacles. */
  paired?: boolean;
  /** An octopus's arm: suckers, a rolled tip and no straight stretch. Unset, it
   * is a horn, a claw, a leg or a fin. */
  supple?: boolean;
  /** Colour of the end: a claw, sucker or lure. */
  tip?: PaletteKey;
}

/** How a limb is made: a tentacle is smooth and has rings enough to coil, and
 * anything thick that is not one grows thorns. */
const finish = (l: Limb): { barbs?: number; rings?: number } => {
  if (l.supple) return { rings: 30 };
  const barbs = l.barbs ?? (l.width >= 0.15 ? Math.round(l.length * 8) : 0);
  return barbs ? { barbs } : {};
};

/** A limb rooted at `at`. Its root and curl decide how it moves. */
const limb = (l: Limb): PartDef[] => {
  const { at, heading, joints, color, tip } = l;
  const curl = l.curl * joints * RAD;
  const [length, width] = [l.length * 1.08, l.width * 1.12];
  const part: PartDef = {
    prim: {
      kind: "tube",
      ...finish(l),
      length,
      width,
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
      length: l.length,
      // Irrational steps: no two limbs of one body share a beat.
      phase: l.phase ?? (heading * 0.0618 + at[1] * 2.7) % (Math.PI * 2),
      swing: l.swing ?? 0.42,
      // Coil further the way it already curls.
      grip: (curl > 0 ? -1 : 1) * (0.6 + ((Math.abs(heading) * 0.031) % 0.5)),
      lag: 3.3, // over half a wave from root to tip: an S, not a pendulum
      arm: {
        heading: heading * RAD,
        curl,
        length,
        ...(l.supple ? { girth: width } : {}),
      },
      ...(l.paired ? {} : { stagger: 1.3 }),
    },
    ...extra(l),
  };
  return [part];
};

/** A pair of bat wings. The root and `heading` place the leading edge. */
const batWings = (w: {
  at: readonly [number, number, number];
  heading: number;
  span: number;
  fingers: number;
  spread: number;
  torn: number;
  swing: number;
  phase?: number;
  minLevel?: number;
  maxLevel?: number;
}): PartDef[] =>
  [true, false].map((skin) => ({
    prim: {
      kind: "wing",
      span: w.span,
      fingers: w.fingers,
      spread: w.spread * RAD,
      torn: w.torn,
      skin,
    },
    scale: [1, 1, 1],
    rot: [0, 0, 0 - w.heading * RAD],
    pos: [w.at[0], w.at[1], w.at[2] + (skin ? 0 : 0.01)],
    color: skin ? "carapace" : "bone",
    tip: skin ? "flesh" : "fang",
    rig: {
      kind: "limb",
      pivot: [w.at[0], w.at[1]],
      length: w.span,
      phase: w.phase ?? 0,
      swing: w.swing,
      grip: -0.5,
      lag: 1.1,
    },
    ...extra({ ...w, mirror: true }),
  }));

/** Long flight feathers, the coverts over them, and small ones over those. In
 * the last form of a body the long ones burn. */
const LAYERS = [
  { quills: 11, long: 0.56, tip: "fang", z: 0, from: 1, to: 4 },
  { quills: 11, long: 0.6, tip: "ichor", z: 0, from: 5, to: 5 },
  { quills: 13, long: 0.32, tip: "fang", z: 0.04, from: 1, to: 5 },
  { quills: 16, long: 0.15, tip: "ivory", z: 0.08, from: 1, to: 5 },
] as const;

/** A pair of feathered wings. The feathers trail clockwise of the arm, so a wing
 * that spreads to the left is rooted left of the spine and mirrored. */
const angelWing = (w: {
  at: readonly [number, number, number];
  heading: number;
  span: number;
  swing: number;
  phase: number;
  /** Degrees that it turns to cover the face. */
  veil?: number;
  minLevel?: number;
  maxLevel?: number;
}): PartDef[] =>
  LAYERS.flatMap(({ quills, long, tip, z, from, to }) => {
    const minLevel = Math.max(from, w.minLevel ?? 1);
    const maxLevel = Math.min(to, w.maxLevel ?? 5);
    if (minLevel > maxLevel) return [];
    const part: PartDef = {
      prim: { kind: "plumage", span: w.span, quills, long, torn: 0.35 },
      scale: [1, 1, 1],
      rot: [0, 0, 0 - w.heading * RAD],
      pos: [w.at[0], w.at[1], w.at[2] + z],
      color: "carapace",
      tip,
      rig: {
        kind: "limb",
        pivot: [w.at[0], w.at[1]],
        length: w.span,
        phase: w.phase,
        swing: w.swing,
        grip: 0.35,
        lag: 1.1,
        ...(w.veil ? { veil: w.veil * RAD } : {}),
      },
      mirror: true,
      minLevel,
      maxLevel,
    };
    return [part];
  });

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
  mouth: readonly [number, number] = [0, 0],
  rings?: number,
): PartDef => {
  const x = mouth[0] + Math.sin(h * RAD) * r;
  const y = mouth[1] + Math.cos(h * RAD) * r;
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
      ...(rings ? { rings } : {}),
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
  orb([x, y, z - r * 0.42], [r * 1.5, r * 1.4, r * 1.1], "sinew", e),
  {
    ...orb([x, y, z], [r * 1.12, r * 1.12, r * 0.8], e.iris ?? "gleam", e),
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
    length: 1.7,
    width: 0.34,
    supple: true,
    color: "flesh",
    tip: "ichor",
  }),
  ...limb({
    at: [0.24, 0.16, 0],
    heading: 145,
    curl: 12,
    joints: 4,
    length: 1.2,
    width: 0.16,
    supple: true,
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
  // The shell: ribs that overlap from one hinge, so its edge is scalloped, with
  // a dark seam between each two and a spine along each.
  ...radial(9, 0, (_, i) => {
    const h = 88 + i * 23;
    const length = 1.16 - Math.abs(i - 4) * 0.05;
    const lie = { cy: 0.14, beat: 0.06, phase: 0 - i * 0.5 };
    return [
      spoke(ORB, [0.54, length, 0.2], h, 0.04, "bone", lie),
      spoke(HEX(0.3), [0.05, length * 0.8, 0.05], h, 0.14, "fang", {
        ...lie,
        z: 0.1,
      }),
      ...(i < 8
        ? [
            spoke(HEX(0.5), [0.09, length * 0.86, 0.1], h + 11.5, 0.1, "maw", {
              ...lie,
              z: 0.07,
            }),
          ]
        : []),
    ];
  }),
  orb([0, 0.16, 0.06], [0.9, 0.5, 0.46], "flesh"),
  // Five throats along the open edge, one for each bolt it breathes.
  ...[-70, -35, 0, 35, 70].flatMap((h) => {
    const x = Math.sin(h * RAD) * 0.6;
    const y = 0.14 + Math.cos(h * RAD) * 0.6;
    return [
      spoke(ORB, [0.34, 0.62, 0.34], h, 0.1, "flesh", { cy: 0.14, z: 0.04 }),
      orb([x, y, 0.1], [0.38, 0.38, 0.34], "sinew"),
      throat(x, y, 0.24, 0.15),
    ];
  }),
  ...limb({
    at: [0.12, -0.3, -0.1],
    heading: 172,
    curl: 8,
    joints: 5,
    length: 1.3,
    width: 0.15,
    supple: true,
    color: "sinew",
    mirror: true,
  }),
];

const LEADING_WING: RigDef = {
  kind: "limb",
  pivot: [0.06, 0.3],
  length: 1.45,
  phase: 0,
  swing: 0.26,
  grip: -0.5, // these three match what `batWings` gives the wing itself
  lag: 1.1,
};

/** Mantle: a ray that sweeps the corridor under two torn wings. */
const MANTLE: PartDef[] = [
  orb([0, 0.16, 0.02], [0.56, 1.16, 0.4], "flesh"),
  orb([0, 0.5, 0.05], [0.5, 0.5, 0.36], "carapace"),
  ...batWings({
    at: [0.06, 0.3, 0],
    heading: 58,
    span: 1.45,
    fingers: 4,
    spread: 86,
    torn: 0.5,
    swing: 0.26,
  }),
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
    length: 1.4,
    width: 0.2,
    supple: true,
    color: "sinew",
    tip: "fang",
  }),
];

/** Bloom: ten petals round a throat of teeth, and no eye. Each petal aims one ring bolt. */
const BLOOM: PartDef[] = [
  ...radial(10, 18, (h, i) =>
    limb({
      at: [Math.sin(h * RAD) * 0.34, Math.cos(h * RAD) * 0.34, 0],
      heading: h,
      curl: i % 2 ? 9 : -9,
      joints: 5,
      length: i % 2 ? 1.3 : 0.95,
      width: 0.28,
      supple: true,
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
  throat(0, 0, 0.16, 0.46),
  ...radial(12, 15, (h) => [tooth(h, 0.48, 0.3, 0.3, 0.12, 0.45, h * RAD * 2)]),
];

/** Whorl: a chiral pinwheel. The only body with no mirror plane. */
const WHORL: PartDef[] = [
  ...radial(4, 20, (h) => [
    ...limb({
      at: [Math.sin(h * RAD) * 0.2, Math.cos(h * RAD) * 0.2, 0],
      heading: h,
      curl: 27,
      joints: 7,
      length: 1.9,
      width: 0.42,
      supple: true,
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

/** Cairn: four faces on one skull, four mouths, one cross of fire. */
const CAIRN: PartDef[] = [
  orb([0, 0, 0], [1.0, 1.0, 0.66], "bone"),
  // Four faces that share one skull, one for each arm of the cross it fires.
  ...radial(4, 0, (h) => {
    const at = (out: number, side = 0) =>
      [
        Math.sin(h * RAD) * out + Math.cos(h * RAD) * side,
        Math.cos(h * RAD) * out - Math.sin(h * RAD) * side,
      ] as const;
    const mouth = at(0.88);
    return [
      spoke(ORB, [0.66, 0.74, 0.6], h, 0.24, "bone", { z: 0.04 }),
      spoke(ORB, [0.46, 0.5, 0.42], h, 0.62, "bone", { z: 0.02 }),
      ...[-1, 1].map((side) => throat(...at(0.56, side * 0.15), 0.27, 0.11)),
      throat(...mouth, 0.16, 0.17),
      ...[-60, -20, 20, 60, 180].map((d) =>
        tooth(h + d, 0.2, 0.2, 0.17, 0.09, 0.4, (h + d) * RAD, mouth),
      ),
    ];
  }),
  ...radial(4, 45, (h) =>
    limb({
      at: [Math.sin(h * RAD) * 0.36, Math.cos(h * RAD) * 0.36, -0.08],
      heading: h - 25,
      curl: 18,
      joints: 4,
      length: 1.15,
      width: 0.22,
      supple: true,
      color: "flesh",
      tip: "ichor",
    }),
  ),
];

/** Gullet: a mouth that learned to fly. Buckshot leaves between the teeth. */
const GULLET: PartDef[] = [
  orb([0, -0.06, -0.06], [1.02, 1.24, 0.56], "carapace"),
  orb([0, 0.28, 0.02], [1.3, 1.18, 0.5], "flesh"),
  throat(0, 0.3, 0.2, 0.5),
  // The teeth hook in over the hole, so the whole front is one mouth.
  ...radial(14, 0, (h, i) => [
    tooth(h, 0.53, 0.3, i % 2 ? 0.26 : 0.4, 0.15, 0.5, i * 0.45, [0, 0.3]),
  ]),
  ...[0, 1, 2].flatMap((i) =>
    eye(0.2 + i * 0.12, -0.42 + i * 0.09, 0.2 - i * 0.03, 0.1 - i * 0.015, {
      mirror: true,
    }),
  ),
  // Fins, not arms: it has nothing to it but the mouth and the way it swims.
  ...limb({
    at: [0.44, -0.1, -0.06],
    heading: 128,
    curl: 14,
    joints: 4,
    length: 0.85,
    width: 0.5,
    flat: 0.3,
    color: "carapace",
    tip: "flesh",
    mirror: true,
    paired: true,
  }),
  ...limb({
    at: [0, -0.5, -0.04],
    heading: 180,
    curl: 0,
    joints: 5,
    length: 1.15,
    width: 0.3,
    supple: true,
    color: "flesh",
    tip: "carapace",
  }),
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
    const root = [Math.sin(a) * 0.38, 0.12 + Math.cos(a) * 0.38] as const;
    // Where a stalk of this length and curl ends.
    const end = (h + 9) * RAD;
    return [
      ...limb({
        at: [root[0], root[1], 0.05],
        heading: h,
        curl: 6,
        joints: 3,
        length: 0.45,
        width: 0.26,
        barbs: 0,
        color: "flesh",
        mirror: true,
        // Rigid: an eye cannot follow a stalk that swings.
      }).map(({ rig, ...stalk }) => stalk),
      ...eye(
        root[0] + Math.sin(end) * 0.46,
        root[1] + Math.cos(end) * 0.46,
        0.1,
        0.19 - i * 0.02,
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
      length: 1.45 - i * 0.16,
      width: 0.15,
      supple: true,
      color: "flesh",
      tip: "ichor",
      mirror: true,
    }),
  ),
];

/** A thin arm that beats time, one after the other down the body. */
const conducts = (
  root: Spot,
  heading: number,
  long: number,
  phase: number,
): PartDef[] => {
  const elbow = step(root, heading + 24, long * 0.48);
  const arm: Arm = [root, elbow, step(elbow, heading - 36, long * 0.44, 0.06)];
  const moves: Moves = { path: [0.08, 0.13], phase, grasp: [0.25, 0.3] };
  return [
    ...bones(arm, 0.13, "starved", "bone", moves),
    ...hand(arm, moves, {
      size: 0.34,
      thumb: -1,
      color: "bone",
      nail: "ichor",
      thick: 0.12,
      spread: 1.2,
    }),
  ].map((p) => ({ ...p, mirror: true }));
};

/** Cantor: a cowl of bone over a throat, and thin arms raised to conduct. It is
 * the one small horror with no eye. */
const CANTOR: PartDef[] = [
  ...[0, 1, 2].flatMap((i) =>
    limb({
      at: [0.07 + i * 0.16, -0.22, -0.04],
      heading: 178 - i * 9,
      curl: 3 + i * 3,
      joints: 6,
      length: 1.05 - i * 0.16,
      width: 0.24,
      flat: 0.45,
      barbs: 0,
      color: "carapace",
      tip: "sinew",
      mirror: true,
    }),
  ),
  ...[56, 88, 120].flatMap((h, i) =>
    conducts([0.26, 0.2 - i * 0.2, 0.02], h, 0.86 - i * 0.08, i * 0.8),
  ),
  orb([0, -0.06, 0], [0.74, 1.04, 0.56], "carapace"),
  orb([0, 0.34, 0.08], [0.86, 0.8, 0.62], "bone"),
  throat(0, 0.44, 0.26, 0.3),
  ...[-60, -20, 20, 60].map((h, i) =>
    spoke(SLAB(0.05, 0.05), [0.1, 0.26, 0.1], h, 0.3, "fang", {
      cy: 0.42,
      z: 0.2,
      beat: 0.25,
      phase: i * 0.8,
    }),
  ),
  ...[-0.3, -0.12, 0.06].map((y) =>
    orb([0, y, 0.24], [0.13, 0.1, 0.12], "ichor"),
  ),
];

const gripping = (
  arm: Arm,
  look: Pick<HandLook, "size" | "heading" | "thumb">,
): PartDef[] => {
  const moves: Moves = { path: [0.07, 0.08], grip: 0.7, grasp: [0.35, 0.3] };
  return [
    ...bones(arm, 0.14, "starved", "carapace", moves),
    ...hand(arm, moves, {
      color: "carapace",
      nail: "bone",
      claw: 0.42,
      thick: 0.13,
      ...look,
    }),
  ].map((p) => ({ ...p, mirror: true }));
};

/** Night-gaunt: the one that flies for the pilot. Thin, horned and winged, with
 * a smooth blank where a face should be. It has no eye and no mouth. */
const NIGHTGAUNT: PartDef[] = [
  ...batWings({
    at: [0.08, 0.22, -0.04],
    heading: 48,
    span: 1.5,
    fingers: 5,
    spread: 104,
    torn: 0.12,
    swing: 0.4,
  }),
  ...limb({
    at: [0, -0.42, 0],
    heading: 180,
    curl: 7,
    joints: 7,
    length: 1.35,
    width: 0.11,
    supple: true,
    color: "carapace",
    tip: "fang",
    swing: 0.5,
  }),
  // Legs folded back, arms thrown forward, and hands that hold on.
  ...gripping(
    [
      [0.1, -0.4, 0.02],
      [0.32, -0.66, 0.05],
      [0.2, -1.02, 0],
    ],
    { size: 0.26, thumb: 1 },
  ),
  ...gripping(
    [
      [0.17, 0.3, 0.06],
      [0.54, 0.42, 0.1],
      [0.5, 0.82, 0.12],
    ],
    { size: 0.36, heading: -12, thumb: -1 },
  ),
  orb([0, -0.05, 0], [0.32, 0.94, 0.3], "carapace"),
  orb([0, 0.2, 0.06], [0.4, 0.4, 0.3], "flesh"),
  orb([0, 0.58, 0.08], [0.3, 0.4, 0.32], "bone"),
  ...limb({
    at: [0.09, 0.68, 0.1],
    heading: 32,
    curl: -14,
    joints: 4,
    length: 0.42,
    width: 0.09,
    color: "bone",
    tip: "fang",
    mirror: true,
    swing: 0.08,
  }),
];

// --- the great ones -------------------------------------------------------------
// Each wears three bodies (StageBoss form, world/stage.ts): levels 1, 3 and 5.
// A part's minLevel is the form that grows it, its maxLevel the last that keeps
// it. In play +Y hangs toward the pilot, so a sheet shows them upside down.

/** A thin ring of light, `r` out from (0, cy). */
const lightRing = (
  r: number,
  bars: number,
  width: number,
  color: PaletteKey,
  at: { cy: number; z: number } & Extra,
): PartDef[] =>
  radial(bars, 0, (h) => [
    spoke(
      SLAB(1, 1),
      [(r * Math.PI * 2.1) / bars, width, 0.05],
      h,
      r,
      color,
      at,
    ),
  ]);

/** Seraph: a shroud of feathers, then six ragged wings round a lidless eye,
 * then a burning wheel. */
const SERAPH: PartDef[] = [
  // With two wings it covers its face. They stay with it to the end.
  ...angelWing({
    at: [-0.15, -0.42, 0.5],
    heading: -98,
    span: 1.75,
    veil: 97,
    swing: 0.06,
    phase: 0,
  }),
  // With two it covers its feet, and in the end they burn away.
  ...angelWing({
    at: [-0.1, -0.1, -0.12],
    heading: -48,
    span: 1.45,
    swing: 0.12,
    phase: -0.9,
    minLevel: 3,
    maxLevel: 4,
  }),
  // And with two it flies.
  ...angelWing({
    at: [-0.14, -0.3, -0.06],
    heading: -142,
    span: 1.7,
    swing: 0.1,
    phase: -1.8,
    minLevel: 3,
  }),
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
      length: 1.6 - i * 0.24,
      width: 0.14,
      supple: true,
      color: "sinew",
      mirror: true,
    }),
  ),
  // Second form: every wing opens an eye.
  ...(
    [
      [0.78, -0.62, 0.66],
      [0.56, 0.2, 0.1],
      [0.66, -1.12, 0.1],
    ] as const
  ).flatMap(([x, y, z]) => eye(x, y, z, 0.15, { mirror: true, minLevel: 3 })),
  // Last form, as Ezekiel saw it: a wheel in a wheel, and their rims are full of
  // eyes. These are only the rims: render/overlay/ships.ts sets them on fire.
  ...lightRing(0.76, 36, 0.045, "ichor", { cy: 0.02, z: -0.24, minLevel: 5 }),
  ...lightRing(1.05, 48, 0.06, "ichor", { cy: 0.02, z: -0.22, minLevel: 5 }),
  ...radial(10, 18, (h) =>
    eye(Math.sin(h * RAD) * 0.92, 0.02 + Math.cos(h * RAD) * 0.92, -0.2, 0.13, {
      minLevel: 5,
    }),
  ),
  // Two tall wings rise over it, and the rest catch fire.
  ...angelWing({
    at: [-0.1, -0.34, -0.12],
    heading: -172,
    span: 1.8,
    swing: 0.12,
    phase: -2.6,
    minLevel: 5,
  }),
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

/** Point at `s` (0 root .. 1 tip) of a limb at rest: hull/bake.ts `tube`. */
const alongLimb = (l: Limb, s: number): readonly [number, number, number] => {
  const shape: V3 = [l.length * 1.08, l.width, l.curl * l.joints];
  const [x, y] = alongHorn([...l.at], l.heading, shape, s);
  return [x, y, l.at[2] + (l.lift ?? 0) * l.joints * s];
};

/** Dreamer: the sleeper under the ice, face first. A smooth dome, two slanted
 * eyes, a beard of long arms and vast wings: nothing else, so it reads at any
 * size. It sleeps in its wings, wakes and opens them, then takes its crown. */
const DREAMER: PartDef[] = [
  // The web hangs from the leading edge toward -X, so a wing's root sits left of
  // the spine. Asleep: folded close.
  ...batWings({
    at: [-0.2, 0, -0.4],
    heading: 212,
    span: 1.35,
    fingers: 4,
    spread: 78,
    torn: 0.3,
    swing: 0.06,
    maxLevel: 2,
  }),
  // Awake: as wide as the thing is terrible.
  ...batWings({
    at: [-0.24, 0.06, -0.4],
    heading: 238,
    span: 2.02,
    fingers: 5,
    spread: 84,
    torn: 0.3,
    swing: 0.1,
    minLevel: 3,
  }),
  // The dome swells behind the face and nothing breaks its outline.
  orb([0, -0.46, 0], [0.9, 1.1, 0.9], "brine"),
  orb([0, 0, 0.06], [0.74, 0.7, 0.74], "brine"),
  // A brow that slopes to the middle: the glare.
  {
    ...orb([0.21, -0.12, 0.36], [0.42, 0.13, 0.24], "carapace"),
    rot: [0, 0, -28 * RAD],
    mirror: true,
  },
  ...eye(0.22, 0.02, 0.36, 0.26, { mirror: true, iris: "ichor" }),
  // The beard hides the mouth: the middle arms hang, the outer ones reach wide,
  // and every tip curls.
  ...[0, 1, 2, 3, 4, 5].flatMap((i) =>
    limb({
      at: [0.06 + i * 0.065, 0.3 - i * 0.055, 0.24 - i * 0.07],
      heading: [2, 14, 30, 46, 62, 78][i],
      curl: [16, -15, 19, -17, 20, -19][i],
      joints: 8,
      length: [2.1, 1.85, 2.25, 1.8, 2.05, 1.7][i],
      width: 0.27 - i * 0.014,
      supple: true,
      color: i % 2 ? "kelp" : "brine",
      tip: "bone",
      mirror: true,
      swing: 0.3,
    }),
  ),
  // The skull splits and light leaks out.
  ...[-9, 38].map(
    (h, i): PartDef => ({
      prim: SLAB(0.1, 0.4),
      scale: [0.06 - i * 0.025, 0.48 - i * 0.24, 0.1],
      rot: [0, 0, 0 - h * RAD],
      pos: [i * 0.08, -0.5 - i * 0.02, 0.43],
      color: "ichor",
      minLevel: 3,
    }),
  ),
  // Last form: a crown of horns, each lit at its root. They sweep out and
  // forward: a horn straight back would leave the top of the window.
  ...[96, 122, 148].flatMap((h, i) => [
    ...limb({
      at: [Math.sin(h * RAD) * 0.4, -0.46 + Math.cos(h * RAD) * 0.5, 0.1],
      heading: h,
      curl: -13,
      joints: 4,
      length: 0.58 - i * 0.09,
      width: 0.24,
      lift: 0.05,
      color: "bone",
      tip: "fang",
      mirror: true,
      paired: true,
      swing: 0.06,
      minLevel: 5,
    }),
    orb(
      [Math.sin(h * RAD) * 0.4, -0.46 + Math.cos(h * RAD) * 0.5, 0.2],
      [0.13, 0.13, 0.1],
      "ichor",
      { mirror: true, minLevel: 5 },
    ),
  ]),
];

/** An orb carried by a limb at `s`, moving as that stretch of it does. */
const carried = (
  l: Limb,
  s: number,
  pos: PartDef["pos"],
  scale: PartDef["scale"],
  color: PaletteKey,
): PartDef => {
  const [root] = limb(l);
  const far = Math.hypot(pos[0] - l.at[0], pos[1] - l.at[1]);
  return {
    ...orb(pos, scale, color, l),
    // Kept a radius short at the tip, so the whole orb turns as one.
    rig: {
      ...(root.rig as RigDef),
      length: s < 1 ? far / s : far - scale[0] / 2,
    },
  };
};

/** A root: a limb knotted with warts that shrink toward its bare tip. */
const root = (l: Limb): PartDef[] => [
  ...limb(l),
  ...[0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7].map((s, i) => {
    const [x, y, z] = alongLimb(l, s);
    const d = l.width * (1.12 - s);
    const side = i % 2 ? 1 : -1;
    return carried(
      l,
      s,
      [x + side * d * 0.16, y, z + d * 0.2],
      [d * 1.05, d * 1.05, d * 0.9],
      i % 3 ? l.color : "carapace",
    );
  }),
];

/** Slide built parts, roots and all: a head modelled round its own centre. */
const shift = (parts: PartDef[], dy: number, dz: number): PartDef[] =>
  parts.map((p) => ({
    ...p,
    pos: [p.pos[0], p.pos[1] + dy, p.pos[2] + dz],
    ...(p.rig
      ? { rig: { ...p.rig, pivot: [p.rig.pivot[0], p.rig.pivot[1] + dy] } }
      : {}),
  }));

/** Where the star's arms point: one at the pilot. */
const STAR = [0, 72, 144, 216, 288] as const;

const onSpoke = (h: number, r: number, side = 0): readonly [number, number] => [
  Math.sin(h * RAD) * r + Math.cos(h * RAD) * side,
  Math.cos(h * RAD) * r - Math.sin(h * RAD) * side,
];

/** The star head: five smooth pale arms, an eye on each, round a beak that
 * chews. Nothing else grows on it, so the star reads before the body does. */
const ELDER_HEAD: PartDef[] = [
  ...STAR.flatMap((h) => [
    spoke(ORB, [0.46, 1.02, 0.34], h, 0.04, "fang", { z: 0.04 }),
    spoke(HEX(0.3), [0.07, 0.62, 0.08], h, 0.24, "bone", { z: 0.2 }),
    ...eye(...onSpoke(h, 0.86), 0.18, 0.17, { pupil: "round" }),
    // Second form: two more open behind each one.
    ...[-1, 1].flatMap((side) =>
      eye(...onSpoke(h, 0.52, side * 0.13), 0.2, 0.09, {
        pupil: "round",
        minLevel: 3,
      }),
    ),
  ]),
  throat(0, 0, 0.2, 0.25),
  ...radial(10, 18, (h) => [
    tooth(h, 0.26, 0.24, 0.2, 0.09, 0.5, 2 + h * RAD * 2),
  ]),
];

const LANTERN_ARM: Limb = {
  at: [-0.24, 0.0, 0.16],
  heading: -125,
  curl: 24,
  joints: 10,
  length: 2.6,
  width: 0.16,
  supple: true,
  color: "sinew",
  tip: "bone",
  swing: 0.2,
  phase: 1.1,
};

const lantern = (): PartDef[] => {
  // The arm coils as it goes, so its last stretch rings one point.
  const ring = [0.72, 0.8, 0.88, 0.96].map((s) => alongLimb(LANTERN_ARM, s));
  const mean = (k: 0 | 1): number =>
    ring.reduce((sum, p) => sum + p[k], 0) / ring.length;
  return [
    ...limb(LANTERN_ARM),
    carried(
      LANTERN_ARM,
      1,
      [mean(0), mean(1), LANTERN_ARM.at[2] - 0.02],
      [0.3, 0.3, 0.28],
      "ichor",
    ),
  ];
};

const HALO = { cy: 0.6, z: 0.16, r: 1.02 } as const;

/** A thin burning ring behind the star. Later, five rays break out of it, one
 * in each gap between the arms. */
const halo = (): PartDef[] => [
  ...lightRing(HALO.r, 44, 0.05, "ichor", HALO),
  ...radial(5, 36, (h) => [
    spoke(HEX(0.05), [0.1, 0.42, 0.06], h, HALO.r + 0.08, "ichor", {
      cy: HALO.cy,
      z: HALO.z,
      minLevel: 3,
    }),
  ]),
];

/** Elder: a star-headed thing older than the moon, carrying its own light.
 * Everything on it comes in fives, like the fight. */
const ELDER: PartDef[] = [
  // Furled: the same fans, shut and laid up along the back.
  ...[0, 1, 2, 3].flatMap((k) =>
    limb({
      at: [0.12 + k * 0.05, -0.02 - k * 0.05, -0.08 - k * 0.04],
      heading: 172 - k * 13,
      curl: k * 3 - 4,
      joints: 4,
      length: 1.42 - k * 0.12,
      width: 0.34,
      flat: 0.3,
      barbs: 5,
      color: k % 2 ? "sinew" : "carapace",
      tip: "flesh",
      swing: 0.06,
      phase: 0 - k * 0.42,
      paired: true,
      mirror: true,
      maxLevel: 2,
    }),
  ),
  // Wings: two torn fans, and a wave that runs down each.
  ...[0, 1].flatMap((row) =>
    Array.from({ length: 6 - row }, (_, k) =>
      limb({
        at: [0.16, 0.02 - k * 0.08, -0.06 - row * 0.09],
        heading: 56 + k * 15 + row * 8,
        curl: 15 - k,
        joints: 4,
        length: 1.6 - k * 0.1 - row * 0.15,
        width: 0.42 - k * 0.02,
        flat: 0.26,
        barbs: 9 - k,
        color: row ? "sinew" : "carapace",
        tip: row ? "carapace" : "flesh",
        swing: 0.17,
        phase: 0 - k * 0.42 - row * 0.8,
        paired: true,
        mirror: true,
        minLevel: 3,
      }),
    ).flat(),
  ),
  // Roots, spread behind it.
  ...[0, 1].flatMap((i) =>
    root({
      at: [0.1 + i * 0.08, -0.56 + i * 0.1, 0.1],
      heading: 176 - i * 26,
      curl: i ? -26 : -20,
      joints: 5,
      length: 1.35 + i * 0.12,
      width: 0.26,
      supple: true,
      color: "flesh",
      tip: "fang",
      swing: 0.24,
      mirror: true,
    }),
  ),
  // The barrel, ridged from collar to roots.
  orb([0, -0.52, 0.02], [0.5, 0.56, 0.44], "flesh"),
  orb([0, -0.2, 0.06], [0.58, 0.7, 0.52], "carapace"),
  orb([0, 0.12, 0.08], [0.48, 0.6, 0.46], "flesh"),
  ...[0, 13, 26].flatMap((h) =>
    limb({
      at: [h * 0.007, 0.3, 0.28 - h * 0.004],
      heading: 180 - h,
      curl: h * 0.5,
      joints: 4,
      length: 1.0,
      width: 0.1,
      color: "sinew",
      swing: 0.06,
      paired: true,
      mirror: h > 0,
    }),
  ),
  // A torn collar where the neck splits open.
  ...radial(10, 18, (h, i) =>
    limb({
      at: [Math.sin(h * RAD) * 0.14, 0.44 + Math.cos(h * RAD) * 0.14, 0.14],
      heading: h,
      curl: i % 2 ? 9 : -7,
      joints: 3,
      length: 0.52 + (i % 3) * 0.07,
      width: 0.24,
      flat: 0.4,
      barbs: 0,
      color: "carapace",
      tip: "fang",
      swing: 0.16,
    }),
  ),
  // Rope arms. One of them holds the light.
  ...limb({
    at: [0.2, -0.1, 0.18],
    heading: 104,
    curl: 17,
    joints: 8,
    length: 2.2,
    width: 0.2,
    supple: true,
    color: "sinew",
    tip: "bone",
    swing: 0.36,
    mirror: true,
  }),
  ...lantern(),
  ...halo(),
  ...shift(ELDER_HEAD, 0.6, 0.3),
  // Last form: more arms than it had, each with a coal in its grip,
  ...[52, 78, 136].flatMap((h, i) => {
    const arm: Limb = {
      at: [0.22, 0.14 - i * 0.16, 0.2],
      heading: h,
      curl: [-13, 14, -12][i],
      joints: 8,
      length: [1.8, 2.15, 2.05][i],
      width: 0.18,
      supple: true,
      color: "sinew",
      tip: "bone",
      swing: 0.3,
      phase: 0.7 + i * 1.9,
      paired: true,
      mirror: true,
      minLevel: 5,
    };
    const [x, y, z] = alongLimb(arm, 1);
    return [
      ...limb(arm),
      carried(arm, 1, [x, y, z], [0.17, 0.17, 0.16], "ichor"),
    ];
  }),
  // and the light gets into its wings.
  ...[0, 1, 2, 3, 4].flatMap((k) =>
    limb({
      at: [0.2, 0.06 - k * 0.12, 0.0],
      heading: 56 + k * 21,
      curl: 7,
      joints: 4,
      length: 1.46 - Math.abs(k - 1.5) * 0.12,
      width: 0.09,
      color: "ichor",
      swing: 0.17,
      phase: 0 - k * 0.68,
      paired: true,
      mirror: true,
      minLevel: 5,
    }),
  ),
];

// --- the crawling chaos ---------------------------------------------------------

const MASK: Extra = { maxLevel: 2 };
const MONK: Extra = { minLevel: 3, maxLevel: 4 };
const HOWL: Extra = { minLevel: 5 };

/** One bone, from joint to joint. */
const bone = (a: Spot, b: Spot, w: number, color: PaletteKey): PartDef => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  return {
    ...orb(
      [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      [w, Math.hypot(dx, dy) * 1.12, w],
      color,
    ),
    rot: [0, 0, 0 - Math.atan2(dx, dy)],
  };
};

/** A leg of the Howler. Its foot is one more hand. */
const stands = (leg: Arm): PartDef[] => {
  const moves: Moves = { path: [0.04, 0.05], grip: 0.2, grasp: [0.15, 0.12] };
  return [
    ...bones(leg, 0.2, "starved", "pitch", moves),
    ...hand(leg, moves, {
      size: 0.46,
      heading: 8,
      thumb: -1,
      color: "pitch",
      nail: "ivory",
      claw: 0.4,
    }),
  ].map((p) => ({ ...p, mirror: true, ...HOWL }));
};

/** A mirrored arm of the Howler, starved and as black as it is. No mask takes the
 * gold cuff off. */
const blessing = (arm: Arm, width: number, heading: number): PartDef[] => {
  const moves: Moves = {
    path: [0.05, 0.07],
    grip: 0.5,
    grasp: [0.25, 0.22],
  };
  const [, elbow, wrist] = arm;
  return [
    ...bones(arm, width, "starved", "pitch", moves),
    ...hangOn(arm, moves, "fore", [
      bone(
        between(elbow, wrist, 0.76),
        between(elbow, wrist, 0.96),
        width * 0.95,
        "gold",
      ),
    ]),
    ...hand(arm, moves, {
      size: 0.52,
      heading,
      thumb: -1,
      color: "pitch",
      nail: "ivory",
      claw: 0.46,
      thick: 0.11,
      spread: 1.15,
    }),
  ].map((p) => ({ ...p, mirror: true, ...HOWL }));
};

/** A stiff cloth of gold with lapis stripes. It widens toward the pilot by
 * `flare`. */
const cloth = (
  [x, y, z]: Spot,
  [wide, tall, deep]: Spot,
  flare: number,
  e: Extra,
  turn = 0,
): PartDef[] => {
  const n = Math.round(tall / 0.105);
  const [c, k] = [Math.cos(turn), Math.sin(turn)];
  return [
    {
      prim: SLAB(flare, 1, 0.22),
      scale: [wide, tall, deep],
      rot: [0, 0, turn],
      pos: [x, y, z],
      color: "gold",
      ...extra(e),
    },
    ...Array.from({ length: n }, (_, i): PartDef => {
      const t = (i + 0.5) / n;
      const down = (t - 0.5) * tall;
      return {
        prim: SLAB(1, 1),
        scale: [wide * (1 + (flare - 1) * t) * 1.02, 0.042, deep * 1.16],
        rot: [0, 0, turn],
        pos: [x - k * down, y + c * down, z],
        color: "lapis",
        ...extra(e),
      };
    }),
  ];
};

/** A broad collar: rings of beads, each a step nearer than the one outside. */
const collar = (
  [x, y, z]: Spot,
  wide: number,
  tall: number,
  e: Extra,
): PartDef[] =>
  [0.55, 0.7, 0.86, 1].map((k, i) =>
    orb(
      [x, y - (1 - k) * tall * 0.34, z + (3 - i) * 0.035],
      [wide * k, tall * k, 0.3],
      i % 2 ? "gold" : "lapis",
      e,
    ),
  );

/** Signs of no alphabet, as strokes: [across, out, length, degrees]. */
const SIGNS: readonly (readonly [number, number, number, number])[][] = [
  [
    [0, 0, 0.2, 0],
    [0.04, 0.05, 0.11, 55],
    [-0.04, -0.05, 0.11, 55],
  ],
  [
    [-0.05, 0, 0.2, 0],
    [0.05, 0, 0.2, 0],
    [0, 0, 0.14, 45],
  ],
  [
    [0, -0.02, 0.17, 0],
    [0, 0.07, 0.15, 90],
    [0, -0.07, 0.09, 90],
  ],
  [
    [-0.04, 0.03, 0.15, 32],
    [0.04, 0.03, 0.15, -32],
    [0, -0.07, 0.09, 0],
  ],
  [
    [0, 0, 0.2, 28],
    [0, 0, 0.2, -28],
    [0, 0.09, 0.12, 90],
  ],
  [
    [0.03, 0, 0.2, 0],
    [-0.04, 0.05, 0.12, -50],
    [-0.04, -0.04, 0.12, 50],
  ],
];

const BAND = { cy: -0.62, z: -0.22 } as const;

/** The halo of the messenger: two rings with a band of signs between them. The
 * whole of it turns, slowly, one way and then back. */
const runes = (): PartDef[] => {
  const turn: RigDef = {
    kind: "limb",
    pivot: [0, BAND.cy],
    length: 0.1, // shorter than the ring is wide, so all of it turns as one
    phase: 0,
    swing: 0.55,
  };
  const signs = radial(12, 0, (h, i) =>
    SIGNS[i % SIGNS.length].map(([across, out, length, tilt]): PartDef => {
      const a = h * RAD;
      const r = 0.75 + out;
      return {
        prim: SLAB(1, 1),
        scale: [0.028, length, 0.04],
        rot: [0, 0, 0 - (h + tilt) * RAD],
        pos: [
          Math.sin(a) * r + Math.cos(a) * across,
          BAND.cy + Math.cos(a) * r - Math.sin(a) * across,
          BAND.z,
        ],
        color: "rune",
      };
    }),
  );
  return [
    ...lightRing(0.58, 32, 0.025, "rune", BAND),
    ...lightRing(0.9, 44, 0.035, "rune", BAND),
    ...signs,
  ].map((p) => ({ ...p, rig: turn }));
};

/** The arms of the king: shoulder, elbow and hand of the right one. */
const REGAL: Arm = [
  [0.34, 0, 0],
  [0.92, 0.26, 0.04],
  [1.2, -0.34, 0.1],
];

/** A bar of one colour, turned clockwise by `h` degrees on the screen. */
const bar = (
  pos: Spot,
  scale: Spot,
  color: PaletteKey,
  h = 0,
  taper = 1,
): PartDef => ({
  prim: SLAB(taper, 1, 0.1),
  scale,
  rot: [0, 0, h * RAD],
  pos,
  color,
});

/** The middle of the mask: a young, calm face of gold with a beard of lapis. */
const maskCore = (): PartDef[] => [
  orb([0, -0.6, 0.2], [0.5, 0.62, 0.42], "gold"),
  orb([0, -0.4, 0.24], [0.3, 0.26, 0.34], "gold"),
  // Nose and mouth.
  bar([0, -0.57, 0.41], [0.04, 0.2, 0.07], "gold", 0, 1.9),
  orb([0, -0.405, 0.41], [0.15, 0.032, 0.04], "hollow"),
  orb([0, -0.37, 0.4], [0.1, 0.035, 0.05], "gold"),
  // The crack runs from the brow through the left eye.
  ...(
    [
      [-0.03, -0.8, 0.12, -24],
      [-0.025, -0.71, 0.1, 30],
      [-0.07, -0.63, 0.1, 26],
    ] as const
  ).map(([x, y, long, h]) =>
    bar([x, y, 0.42], [0.014, long, 0.03], "hollow", h),
  ),
  // The beard.
  {
    prim: HEX(1.35),
    scale: [0.08, 0.27, 0.08],
    pos: [0, -0.17, 0.38],
    color: "lapis",
  },
  ...[0, 1, 2].map((i) =>
    orb([0, -0.26 + i * 0.08, 0.38], [0.1, 0.022, 0.1], "gold"),
  ),
];

/** The right side of the mask: an eye drawn long with kohl, and the cloth that
 * opens round the face like the hood of a cobra. */
const maskSide = (): PartDef[] => [
  {
    ...orb([0.115, -0.6, 0.385], [0.2, 0.1, 0.05], "lapis"),
    rot: [0, 0, -0.1],
  },
  bar([0.225, -0.6, 0.36], [0.09, 0.022, 0.03], "lapis", -8),
  {
    ...orb([0.11, -0.6, 0.41], [0.14, 0.062, 0.04], "hollow"),
    rot: [0, 0, -0.1],
  },
  orb([0.105, -0.6, 0.43], [0.042, 0.05, 0.03], "ichor"),
  {
    ...orb([0.12, -0.69, 0.39], [0.2, 0.026, 0.04], "lapis"),
    rot: [0, 0, 0.12],
  },
  // The pleats take the light in turns.
  ...Array.from({ length: 11 }, (_, i): PartDef => {
    const h = 28 + i * 12;
    const out = 0.6 - 0.16 * (i / 10) ** 2 - 0.1 * (1 - i / 10) ** 3;
    const mid = 0.14 + out / 2;
    return {
      prim: SLAB(2.6, 0.6, 0.12),
      scale: [0.052, out, 0.2],
      rot: [0, i % 2 ? 0.45 : -0.45, 0 - h * RAD],
      pos: [Math.sin(h * RAD) * mid, -0.62 + Math.cos(h * RAD) * mid, 0.05],
      color: i % 2 ? "lapis" : "gold",
    };
  }),
  // The end of the cloth, on the breast.
  ...cloth([0.27, -0.1, 0.2], [0.17, 0.5, 0.1], 0.7, {}),
];

/** The double crown. Its white half shines, and lights the face under it. */
const pshent = (): PartDef[] => [
  orb([0, -0.86, 0.14], [0.56, 0.12, 0.46], "gold"),
  // Both halves are turned in one piece: any joint in them reads as a stopper.
  ...drape(
    [0, -1.12, 0.05],
    0,
    { length: 0.28, line: [0.31, 0.28, 0.26], deep: 0.74, folds: 0 },
    "gold",
  ),
  ...drape(
    [0, -1.6, 0.03],
    0,
    {
      length: 0.62,
      line: [0.09, 0.085, 0.12, 0.18, 0.21, 0.19],
      deep: 0.85,
      folds: 0,
    },
    "rune",
  ),
  orb([0, -1.6, 0.03], [0.18, 0.13, 0.153], "rune"),
  bar([0, -1.2, -0.16], [0.36, 0.5, 0.07], "gold", 0, 1.4),
  // The cobra on the brow.
  orb([0, -0.93, 0.36], [0.13, 0.2, 0.08], "lapis"),
  orb([0, -0.98, 0.41], [0.06, 0.13, 0.07], "gold"),
];

/** A stone nearly black, with red in its cuts, held by a band of metal. */
const stone = ([x, y, z]: Spot, r: number): PartDef[] => [
  ...[-1, 1].map(
    (side): PartDef => ({
      prim: HEX(side > 0 ? 0.3 : 3),
      scale: [side > 0 ? r * 1.5 : r * 0.5, r, side > 0 ? r : r * 0.33],
      pos: [x, y + side * r * 0.5, z],
      color: "slate",
    }),
  ),
  bar([x, y, z + 0.02], [r * 1.62, r * 0.18, r * 1.1], "gold"),
  ...[-1, 1].flatMap((across) =>
    [-1, 1].map((side) =>
      bar(
        [x + across * r * 0.22, y + side * r * 0.45, z + r * 0.46],
        [0.016, r * 0.66, 0.03],
        "blood",
        across * side * -20,
      ),
    ),
  ),
];

type Drape = Extract<PrimDef, { kind: "drape" }>;

/** Cloth from `pos` down, turned clockwise by `h`. With a `border`, the last
 * stretch of it, to the hem, has that colour and a little more body. */
const drape = (
  pos: Spot,
  h: number,
  cut: Partial<Drape> & Pick<Drape, "length" | "line">,
  color: PaletteKey,
  border?: readonly [PaletteKey, number],
): PartDef[] => {
  const sheet = (scale: number, dye: PaletteKey, from: number, to: number) => ({
    prim: {
      kind: "drape",
      open: [0, 0],
      deep: 0.6,
      folds: 12,
      fold: 0.14,
      sag: 0,
      torn: 0,
      ...cut,
      from,
      to,
    } satisfies Drape,
    scale: [scale, 1, scale] as Spot,
    rot: [0, 0, 0 - h * RAD] as Spot,
    pos,
    color: dye,
  });
  if (!border) return [sheet(1, color, 0, 1)];
  const [dye, wide] = border;
  return [sheet(1, color, 0, 1 - wide * 0.8), sheet(1.02, dye, 1 - wide, 1)];
};

/** Robes of every colour: a long torn one, and over it two wraps with a hem of
 * gold that part behind the apron. */
const robe = (): PartDef[] => [
  // The breast of the robe, from the collar into the belt.
  ...drape(
    [0, 0.08, 0],
    0,
    { length: 0.5, line: [0.34, 0.28, 0.23], fold: 0.06, deep: 0.66 },
    "silk",
  ),
  orb([0, 0.58, 0.08], [0.5, 0.13, 0.4], "gold"),
  ...cloth([0, 1.0, 0.36], [0.13, 0.8, 0.08], 1.5, {}),
  ...drape(
    [0, 0.54, 0.04],
    0,
    {
      length: 0.4,
      line: [0.24, 0.36, 0.46],
      open: [0.04, 0.08, 0.17],
      fold: 0.08,
    },
    "silk",
    ["gold", 0.16],
  ),
  ...drape(
    [0, 0.54, 0.02],
    0,
    {
      length: 0.74,
      line: [0.23, 0.36, 0.48, 0.58],
      open: [0.03, 0.05, 0.06, 0.08],
      fold: 0.1,
    },
    "silk",
    ["gold", 0.1],
  ),
  ...drape(
    [0, 0.56, 0],
    0,
    {
      length: 1.02,
      line: [0.2, 0.3, 0.4, 0.5],
      deep: 0.44,
      torn: 0.24,
      folds: 14,
    },
    "silk",
  ),
];

const across = (j: JointDef): JointDef => ({
  ...j,
  elbow: [0 - j.elbow[0], j.elbow[1]],
  wrist: [0 - j.wrist[0], j.wrist[1]],
  path: [0 - j.path[0], j.path[1]],
});

/** The same part on the other side of the body, alone. */
const flipped = (p: PartDef): PartDef => {
  const [rx, ry, rz] = p.rot ?? [0, 0, 0];
  const { rig } = p;
  return {
    ...p,
    rot: [rx, 0 - ry, 0 - rz],
    pos: [0 - p.pos[0], p.pos[1], p.pos[2]],
    ...(rig
      ? {
          rig: {
            ...rig,
            pivot: [0 - rig.pivot[0], rig.pivot[1]],
            swing: 0 - (rig.swing ?? 0),
            grip: 0 - (rig.grip ?? 0),
            ...(rig.joint ? { joint: across(rig.joint) } : {}),
          },
        }
      : {}),
  };
};

/** How the arms of the king and of the monk move, and all that they carry. */
const ROBED: Moves = { path: [0.05, 0.07], grip: 0.3, grasp: [0.2, 0.2] };

/** A wide sleeve from the shoulder to `t` of the way down the forearm. Its low
 * side hangs from the arm. */
const sleeve = (
  arm: Arm,
  t: number,
  cut: Partial<Drape> & Pick<Drape, "line">,
  color: PaletteKey,
  border: readonly [PaletteKey, number],
): PartDef[] => {
  const [from, elbow, hand] = arm;
  const end = between(elbow, hand, t);
  const [dx, dy] = [end[0] - from[0], end[1] - from[1]];
  return drape(
    from,
    Math.atan2(dx, dy) / RAD,
    { deep: 0.8, folds: 8, ...cut, length: Math.hypot(dx, dy) },
    color,
    border,
  ).map((p) => ({ ...p, mirror: true, rig: rigOf(arm, ROBED, "cloth") }));
};

/** One finger of a starved hand, from joint to joint: long thin bones, a knuckle
 * at each bend, and a nail like a needle. */
const finger = (
  joints: readonly Spot[],
  w: number,
  knuckle = 1.15,
): PartDef[] =>
  joints.slice(1).flatMap((to, i): PartDef[] => {
    const nail = i === joints.length - 2;
    const thin = w * (nail ? 0.75 : 0.72 - i * 0.08);
    const long: PartDef = {
      ...bone(joints[i], to, thin, "ivory"),
      prim: HEX(nail ? 0.08 : 0.85),
    };
    if (nail) return [long];
    return [long, orb(to, [w * knuckle, w * knuckle, w * knuckle], "ivory")];
  });

/** An open hand of bone about `heading`. Each joint droops by `droop` more. */
const openHand = (
  arm: Arm,
  heading: number,
  size: number,
  droop: number,
): PartDef[] => [
  ...hangOn(arm, ROBED, "hand", [
    orb(arm[2], [size * 0.17, size * 0.17, size * 0.17], "ivory"),
  ]),
  ...(
    [
      [-52, 0.52, 0.2], // the thumb
      [-17, 0.86, 0.36],
      [-4, 1, 0.38],
      [9, 0.95, 0.37],
      [23, 0.78, 0.34],
    ] as const
  ).flatMap(([spread, long, palm], i) => {
    const h = heading + spread;
    const knuckle = step(arm[2], h, palm * size, 0.05);
    const second = step(knuckle, h + spread * 0.5 + droop, long * 0.4 * size);
    const third = step(second, h + droop * 2.4, long * 0.3 * size);
    const tip = step(third, h + droop * 3.6, long * 0.36 * size);
    const rig = rigOf(arm, ROBED, "hand", {
      knuckle: [knuckle[0], knuckle[1]],
      heading: (h + droop * 2) * RAD,
      length: long * size,
      beat: i * 0.8,
    });
    const joints = [arm[2], knuckle, second, third, tip];
    return finger(joints, size * 0.085).map((p) => ({ ...p, rig }));
  }),
];

/** The gold cuff at the wrist. */
const cuff = (arm: Arm): PartDef[] => {
  const [, elbow, wrist] = arm;
  const [low, high] = [0.68, 0.88].map((t) => between(elbow, wrist, t));
  return hangOn(arm, ROBED, "fore", [bone(low, high, 0.14, "gold")]);
};

/** What a sleeve lets out: the two bare bones of a forearm. */
const forearm = (arm: Arm): PartDef[] => {
  const [, [ex, ey, ez], [hx, hy, hz]] = arm;
  return [-1, 1].map((side) => ({
    ...bone(
      [ex + side * 0.045, ey, ez],
      [hx + side * 0.02, hy, hz],
      0.062,
      "ivory",
    ),
    prim: HEX(0.8),
    mirror: true,
    rig: rigOf(arm, ROBED, "fore"),
  }));
};

/** A cuff, and a fist of bone round a staff: the back of the hand lies along it,
 * four fingers go over it, and the thumb locks them. */
const grasp = (arm: Arm): PartDef[] => {
  const [x, y, z] = arm[2];
  const heel: Spot = [x + 0.03, y + 0.26, z + 0.02];
  const fist = [-0.15, -0.055, 0.04, 0.125].flatMap((up, i) => {
    const knuckle: Spot = [x + 0.13 - i * 0.008, y + up, z + 0.1];
    const over: Spot = [x + 0.01, y + up - 0.02, z + 0.2];
    return [
      stick(heel, knuckle, 0.06, 0.9, "ivory"),
      orb(knuckle, [0.09, 0.09, 0.09], "ivory"),
      stick(knuckle, over, 0.078, 0.9, "ivory"),
      stick(over, [x - 0.12, y + up + 0.02, z + 0.12], 0.07, 0.3, "ivory"),
    ];
  });
  const thumb: Spot = [x - 0.1, y + 0.14, z + 0.14];
  return [
    ...cuff(arm),
    ...hangOn(arm, ROBED, "hand", [
      ...fist,
      orb(heel, [0.13, 0.13, 0.12], "ivory"),
      stick(heel, thumb, 0.08, 0.9, "ivory"),
      stick(thumb, [x - 0.06, y - 0.06, z + 0.22], 0.075, 0.35, "ivory"),
    ]),
  ].map((p) => ({ ...p, mirror: true }));
};

/** A staff through the hand, banded, and what its head is made of. */
const staff = (
  arm: Arm,
  long: number,
  head: (top: Spot) => PartDef[],
): PartDef[] => {
  const [x, y, z] = arm[2];
  const foot: Spot = [x - 0.06, y + 0.42, z + 0.1];
  const top: Spot = [x + 0.08, y - long, z + 0.1];
  return [
    bone(foot, top, 0.075, "gold"),
    ...[0.1, 0.3, 0.7, 0.88].map((t) =>
      bone(between(foot, top, t), between(foot, top, t + 0.06), 0.1, "lapis"),
    ),
    ...head(top),
  ].map((p) => ({ ...p, rig: rigOf(arm, ROBED, "hand") }));
};

const crook = (arm: Arm): PartDef[] =>
  staff(arm, 0.62, ([x, y, z]) => {
    const r = 0.17;
    const at = (h: number): Spot => [
      x - r + Math.cos(h * RAD) * r,
      y - Math.sin(h * RAD) * r,
      z,
    ];
    return [0, 1, 2, 3, 4, 5].map((i) =>
      bone(at(i * 38 - 4), at(i * 38 + 38), 0.085, i % 2 ? "lapis" : "gold"),
    );
  });

/** Three cords with a drop of lapis at the end of each. */
const flail = (arm: Arm): PartDef[] =>
  staff(arm, 0.62, ([x, y, z]) =>
    [3, 15, 27].flatMap((h, k) => {
      const at = (t: number): Spot => [
        x + Math.sin(h * RAD) * t,
        y + Math.cos(h * RAD) * t,
        z + 0.04 - k * 0.02,
      ];
      return [
        bone(at(0), at(0.46), 0.04, "gold"),
        bone(at(0.2), at(0.26), 0.08, "gold"),
        bone(at(0.4), at(0.62), 0.1, "lapis"),
        bone(at(0.6), at(0.66), 0.07, "gold"),
      ];
    }),
  );

/** Where a face must be: the mouth of a lamprey, row within row of teeth. The
 * rows bite in turn, from the lip inward. */
const lamprey = (y: number, z: number, r: number): PartDef[] => [
  orb([0, y, z - 0.1], [r * 2.56, r * 2.56, r * 0.9], "blood"),
  throat(0, y, z, r * 1.08),
  ...(
    [
      [1.04, 16, 0.5, 0.19],
      [0.84, 13, 0.42, 0.17],
      [0.58, 10, 0.32, 0.14],
      [0.36, 7, 0.22, 0.11],
    ] as const
  ).flatMap(([out, n, long, wide], row) =>
    radial(n, row * 9, (h) => [
      {
        ...tooth(
          h,
          out * r,
          z + r * (0.3 - row * 0.03),
          long * r,
          wide * r * 1.5,
          0.5,
          row * 1.1,
          [0, y],
          6,
        ),
        color: "ivory",
        tip: "ivory",
      } satisfies PartDef,
    ]),
  ),
];

/** The hood, deep and pointed, with nothing in it but the dark. */
const hood = (): PartDef[] => [
  ...drape(
    [0, -1.56, -0.06],
    0,
    {
      length: 1.5,
      line: [0.012, 0.17, 0.36, 0.51, 0.56, 0.44],
      open: [0, 0, 0.13, 0.33, 0.34, 0.16],
      deep: 0.8,
      folds: 6,
      fold: 0.05,
    },
    "saffron",
  ),
  ...drape(
    [0, -1.5, -0.12],
    0,
    { length: 1.4, line: [0, 0.15, 0.34, 0.48, 0.52, 0.4], deep: 0.25 },
    "hollow",
  ),
];

/** The arms of the monk: shoulder, elbow and hand of the right one. */
const BLESSING: Arm = [
  [0.3, 0.1, 0],
  [0.78, 0.42, 0.06],
  [1.24, 0.5, 0.14],
];

/** The habit: a cape in two steps, sleeves that hang to the knee, and a robe with
 * a lining of red that stands open down the middle. */
const habit = (): PartDef[] => [
  ...drape(
    [0, -0.14, 0.02],
    0,
    {
      length: 0.4,
      line: [0.4, 0.5, 0.62],
      open: [0, 0.01, 0.05],
      fold: 0.09,
      deep: 0.66,
    },
    "saffron",
  ),
  ...drape(
    [0, -0.04, -0.02],
    0,
    {
      length: 0.66,
      line: [0.3, 0.6, 0.74, 0.82],
      open: [0, 0.03, 0.07, 0.11],
      folds: 14,
      fold: 0.11,
      torn: 0.08,
    },
    "saffron",
    ["brocade", 0.3],
  ),
  ...drape(
    [0, 0.1, -0.03],
    0,
    {
      length: 1.42,
      line: [0.36, 0.44, 0.56, 0.74],
      open: [0.11, 0.12, 0.13, 0.15],
      folds: 16,
      torn: 0.17,
    },
    "saffron",
    ["brocade", 0.16],
  ),
  ...drape(
    [0, 0.1, -0.03],
    0,
    {
      length: 1.16,
      line: [0.33, 0.4, 0.5, 0.62],
      open: [0.07, 0.08, 0.085, 0.1],
      deep: 0.48,
      folds: 16,
    },
    "blood",
  ),
  ...sleeve(
    BLESSING,
    0.72,
    { line: [0.15, 0.19, 0.25, 0.3], sag: 1.5, torn: 0.14 },
    "saffron",
    ["brocade", 0.16],
  ),
];

/** Nyarlathotep: a thousand masks, and the fight tears off three. What never
 * changes says that it is one being: the pale wheel behind the head, wet violet
 * flesh, hands of thin bone and the gold it wears. A king, then a monk in yellow with a
 * mouth for a face, then what comes out of that mouth. */
const CHAOS: PartDef[] = [
  // The Pharaoh, as Carter met him: tall and slim, the young face of an antique
  // king, robes of every colour, and a crown that shines by itself. The face is
  // a mask, and it has a crack.
  ...maskCore().map((p) => ({ ...p, ...MASK })),
  ...maskSide().map((p) => ({ ...p, ...MASK, mirror: true })),
  ...pshent().map((p) => ({ ...p, ...MASK })),
  ...collar([0, -0.02, 0.06], 1.0, 0.42, MASK),
  // The Shining Trapezohedron hangs on the collar by its band.
  ...stone([0, 0.38, 0.38], 0.23).map((p) => ({ ...p, ...MASK })),
  orb([0, 0.28, -0.02], [0.52, 0.8, 0.36], "pitch", MASK),
  ...robe().map((p) => ({ ...p, ...MASK })),
  // Arms spread wide, in sleeves, with the crook in one hand and the flail in
  // the other, both clear of the wheel.
  ...forearm(REGAL).map((p) => ({ ...p, ...MASK })),
  ...grasp(REGAL).map((p) => ({ ...p, ...MASK })),
  ...sleeve(REGAL, 0.34, { line: [0.15, 0.17, 0.2], sag: 1.9 }, "silk", [
    "gold",
    0.1,
  ]).map((p) => ({ ...p, ...MASK })),
  ...crook(REGAL).map((p) => ({ ...p, ...MASK })),
  ...flail(REGAL).map((p) => ({ ...flipped(p), ...MASK })),
  // It does not stand on the steps. Something black carries it.
  ...[8, 40, 72].flatMap((h, i) =>
    limb({
      at: [0.09 + i * 0.12, 1.38 - i * 0.05, -0.16],
      heading: h,
      curl: [16, -14, -20][i],
      joints: 6,
      length: [0.75, 0.95, 1.0][i],
      width: 0.17 - i * 0.015,
      supple: true,
      color: "pitch",
      tip: "blood",
      mirror: true,
      paired: true,
      swing: 0.2,
      ...MASK,
    }),
  ),

  // The Yellow Monk, the high-priest of Leng who is not to be described. The
  // silken mask is off, and there is no face: only a mouth like a lamprey's.
  ...habit().map((p) => ({ ...p, ...MONK })),
  ...hood().map((p) => ({ ...p, ...MONK })),
  ...lamprey(-0.52, 0.06, 0.345).map((p) => ({ ...p, ...MONK })),
  orb([0, 0.5, -0.06], [0.5, 1.2, 0.34], "pitch", MONK),
  ...forearm(BLESSING).map((p) => ({ ...p, ...MONK })),
  ...[...cuff(BLESSING), ...openHand(BLESSING, 66, 0.6, -11)].map((p) => ({
    ...p,
    mirror: true,
    ...MONK,
  })),
  // What wriggles under the silk.
  ...[0, 12, 27, 44].flatMap((h, i) =>
    limb({
      at: [Math.sin(h * RAD) * 0.3, 0.95 - i * 0.03, 0.02 - i * 0.05],
      heading: h,
      curl: [9, -13, 16, 20][i],
      joints: 7,
      length: [1.15, 1.15, 1.1, 1.0][i],
      width: [0.2, 0.17, 0.16, 0.14][i],
      supple: true,
      color: "pitch",
      tip: "blood",
      ...(i ? { mirror: true } : {}),
      swing: 0.26,
      ...MONK,
    }),
  ),

  // The Howler: a priest, tall and starved, arms spread in a blessing. It has no
  // face, only a hole, and over it the head goes on as one red tongue.
  ...collar([0, -0.04, 0.04], 1.02, 0.3, HOWL),
  orb([0, 0.02, -0.04], [1.18, 0.24, 0.34], "pitch", HOWL),
  ...[0, 1, 2, 3].map(
    (i): PartDef => ({
      ...bone(
        [0.04, 0.1 + i * 0.1, 0.17],
        [0.27 - i * 0.04, 0.17 + i * 0.1, 0.09],
        0.045,
        "bone",
      ),
      mirror: true,
      ...HOWL,
    }),
  ),
  orb([0, 0.2, 0], [0.6, 0.48, 0.34], "pitch", HOWL),
  {
    prim: SLAB(0.4, 0.8, 0.28),
    scale: [0.46, 0.72, 0.26],
    pos: [0, 0.48, 0],
    color: "pitch",
    ...HOWL,
  },
  orb([0, 0.86, 0], [0.38, 0.26, 0.28], "pitch", HOWL),
  orb([0, 0.77, 0.04], [0.36, 0.09, 0.28], "gold", HOWL),
  ...cloth([0, 1.04, 0.18], [0.15, 0.5, 0.08], 0.7, HOWL),
  orb([0, -0.3, 0.06], [0.32, 0.6, 0.32], "blood", HOWL),
  orb([0, -0.24, 0.22], [0.13, 0.4, 0.05], "hollow", HOWL),
  orb([0, -0.24, 0.19], [0.22, 0.5, 0.08], "blood", HOWL),
  ...limb({
    at: [0, -0.42, 0.12],
    heading: 132,
    curl: 46,
    joints: 8,
    length: 1.85,
    width: 0.34,
    supple: true,
    color: "blood",
    lift: 0.03,
    swing: 0.12,
    ...HOWL,
    // A heave must not straighten it: the coil is its outline.
  }).map((p) => ({ ...p, rig: { ...(p.rig as RigDef), grip: 0.2 } })),
  ...[128, 88].flatMap((h, i) =>
    limb({
      at: [0.1, -0.3 + i * 0.1, 0.2],
      heading: h,
      curl: i ? 34 : -34,
      joints: 6,
      length: 0.8,
      width: 0.09,
      supple: true,
      color: "blood",
      mirror: true,
      swing: 0.3,
      ...HOWL,
    }),
  ),
  // Four pairs of arms, one above the other, evenly spread.
  ...blessing(
    [
      [0.44, -0.04, -0.12],
      [0.84, -0.54, -0.12],
      [1.0, -0.94, 0],
    ],
    0.12,
    165,
  ),
  ...blessing(
    [
      [0.52, 0, -0.06],
      [1.1, -0.1, -0.06],
      [1.46, -0.52, 0.02],
    ],
    0.13,
    148,
  ),
  ...blessing(
    [
      [0.52, 0.06, 0],
      [1.08, 0.34, 0],
      [1.58, 0.2, 0.06],
    ],
    0.13,
    105,
  ),
  ...blessing(
    [
      [0.44, 0.1, 0.06],
      [0.82, 0.66, 0.06],
      [1.28, 0.9, 0.1],
    ],
    0.12,
    60,
  ),
  ...stands([
    [0.11, 0.88, 0],
    [0.27, 1.3, 0.08],
    [0.2, 1.68, 0],
  ]),
  ...[20, 44].flatMap((h, i) =>
    limb({
      at: [0.1, 0.88, -0.14],
      heading: h,
      curl: i ? 12 : -9,
      joints: 6,
      length: 1.4 - i * 0.2,
      width: 0.13,
      supple: true,
      color: "pitch",
      tip: "blood",
      mirror: true,
      swing: 0.26,
      ...HOWL,
    }),
  ),
  // Behind all of them, so the depth test skips what they hide.
  ...runes(),
];

// --- what the cantors call --------------------------------------------------------

/** Shoggoth: a heap that makes eyes and mouths where it needs them. */
const SHOGGOTH: PartDef[] = [
  orb([0, 0, 0], [1.3, 1.16, 0.7], "kelp"),
  orb([0.44, 0.3, 0.08], [0.78, 0.7, 0.6], "brine"),
  orb([-0.5, 0.16, 0.04], [0.74, 0.86, 0.56], "kelp"),
  orb([-0.2, -0.46, 0.06], [0.86, 0.66, 0.58], "brine"),
  orb([0.5, -0.36, 0.02], [0.62, 0.68, 0.5], "kelp"),
  ...(
    [
      [-0.12, 0.34, 0.24],
      [0.44, -0.3, 0.15],
      [-0.52, -0.2, 0.13],
    ] as const
  ).flatMap(([x, y, r], i) => [
    throat(x, y, 0.36, r),
    ...radial(8, 20 * i, (h) => [
      tooth(h, r, 0.4, r * 0.9, 0.08, 0.4, i * 2 + h * RAD, [x, y]),
    ]),
  ]),
  ...(
    [
      [0.4, 0.42, 0.15],
      [0.64, 0.14, 0.09],
      [-0.56, 0.3, 0.12],
      [0.06, -0.12, 0.13],
      [-0.2, -0.56, 0.11],
      [0.16, -0.5, 0.07],
      [-0.3, 0.02, 0.07],
    ] as const
  ).flatMap(([x, y, r]) => eye(x, y, 0.42, r, { pupil: "round" })),
  ...[20, 74, 118, 163, 214, 262, 318].flatMap((h, i) =>
    limb({
      at: [Math.sin(h * RAD) * 0.5, Math.cos(h * RAD) * 0.46, -0.04],
      heading: h,
      curl: i % 2 ? 17 : -15,
      joints: 5,
      length: 1.0 + (i % 3) * 0.16,
      width: 0.27,
      supple: true,
      color: i % 2 ? "brine" : "kelp",
      tip: "flesh",
      swing: 0.4,
    }),
  ),
];

/** How a grammar is drawn: degrees in one turn, and how much shorter a step is on
 * each twig than on what bears it. */
interface Habit {
  turn: number;
  shrink: number;
}

/** A bough and all that branches off it, as `axis` says. Every twig rides the
 * bough at the place where it leaves it, so the water never parts them. */
const bough = (l: Limb, axis: Axis, { turn, shrink }: Habit): PartDef[] => {
  const grow = (
    from: Limb,
    { steps, turn: bends, twigs }: Axis,
    rig?: RigDef,
  ): PartDef[] => {
    const line = { ...from, curl: from.curl + (bends * turn) / from.joints };
    const [stem] = limb(line);
    const own = rig ?? (stem.rig as RigDef);
    return [
      { ...stem, rig: own },
      ...twigs.flatMap(({ at, axis: twig }, i) => {
        const s = Math.min(at, 0.8); // the tip is too thin to bear one
        const [x, y, z] = alongLimb(line, s);
        const far = Math.hypot(x - l.at[0], y - l.at[1]);
        // No two forks of a tree open equally wide.
        const wide = 0.8 + ((i * 0.37 + far * 2.3) % 0.45);
        const heading =
          line.heading +
          line.curl * line.joints * s ** 1.35 +
          twig.lean * turn * wide;
        const length = (line.length / steps) * twig.steps * shrink;
        return grow(
          {
            ...line,
            at: [x, y, z],
            heading,
            curl: 0,
            length,
            width: line.width * (1.05 - s * 0.75),
          },
          twig,
          { ...own, length: rig ? Math.max(rig.length, far) : far / s },
        );
      }),
    ];
  };
  return grow(l, axis);
};

const BOUGH = {
  joints: 8,
  barbs: 0,
  color: "hide",
  tip: "bone",
  swing: 0.24,
} as const;

/** A goat's leg: a heavy thigh, a shank that bends back at the hock, and two
 * toes. */
const goatLeg = (hip: Spot, knee: Spot, w: number): PartDef[] => {
  const shank: Limb = {
    at: knee,
    heading: -34,
    curl: 17,
    joints: 4,
    length: w * 1.75,
    width: w * 0.74,
    color: "hide",
  };
  const [x, y, z] = alongLimb(shank, 0.78);
  const [low] = limb({ ...shank, barbs: 0 });
  const leg: Arm = [hip, knee, [x, y, z]];
  // It shifts its weight, and the hoof is put down flat.
  const moves: Moves = { path: [0.03, 0.05], holds: true };
  const toe = (side: number): PartDef => ({
    prim: SLAB(0.55, 0.5, 0.2),
    scale: [w * 0.3, w * 0.5, w * 0.5],
    rot: [0, 0, Math.PI + side * 0.12],
    pos: [x + side * w * 0.15, y + w * 0.1, z + 0.02],
    color: "bone",
  });
  return [
    ...hangOn(leg, moves, "upper", [
      bone(hip, knee, w * 1.2, "hide"),
      orb(knee, [w * 0.84, w * 0.84, w * 0.84], "hide"),
    ]),
    ...hangOn(leg, moves, "fore", [low]),
    ...hangOn(leg, moves, "hand", [toe(-1), toe(1)]),
  ].map((p) => ({ ...p, mirror: true }));
};

/** Teeth down both sides of a mouth that is torn open from top to bottom. */
const gash = (n: number, [x, y, z]: Spot, [rx, ry]: [number, number]) =>
  Array.from({ length: n }, (_, i) => (2 * (i + 0.5)) / n - 1).flatMap((t, i) =>
    [-1, 1].map((side) => {
      const rim = rx * Math.sqrt(1 - t * t);
      return tooth(
        side * 90 + t * 24,
        rim,
        z,
        rx * (i % 2 === (side > 0 ? 0 : 1) ? 1.25 : 0.8),
        0.075,
        0.3,
        i * 0.5,
        [x, y + t * ry],
      );
    }),
  );

/** Degrees from one leaf to the next round a stem (phyllotaxis): no two of them
 * ever stand in line, so each finds the widest gap that is left. */
const GOLDEN = 137.508;
/** Each bough parts low, and its twigs part again, into long whips. */
const ROPES: Rules = { X: "F[+X][-X]F+F" };
/** The same growth, seen in a mirror. */
const ROPES_LEFT: Rules = { X: "F[-X][+X]F-F" };

/** Dark Young: a dead tree that walks. Its boughs root low and twist into the
 * trunk, it stands on goat's legs, and the trunk is torn open into a mouth. */
const DARK_YOUNG: PartDef[] = [
  ...goatLeg([0.06, 0.3, -0.2], [0.16, 0.5, -0.2], 0.25),
  ...goatLeg([0.2, 0.24, -0.02], [0.42, 0.48, 0.04], 0.36),
  // The trunk: a waist between the haunches and the fork.
  orb([0, 0.26, 0], [0.8, 0.6, 0.52], "hide"),
  orb([0, -0.1, -0.02], [0.56, 1.1, 0.48], "hide"),
  // The crown. The low boughs are the oldest, so they are the longest and have
  // forked once more.
  ...Array.from({ length: 7 }, (_, i) => i / 6).flatMap((up, i) => {
    const round = (i * GOLDEN + 262) * RAD;
    const [side, front] = [Math.sin(round), Math.cos(round)];
    return bough(
      {
        ...BOUGH,
        at: [side * 0.27, 0.34 - up * 0.66, front * 0.16 - 0.04],
        heading: 180 - side * (8 + up * 10),
        curl: 0 - side * (13 - up * 8),
        length: 1.45 - up * 0.45,
        width: 0.3 - up * 0.08,
      },
      grown("X", side > 0 ? ROPES : ROPES_LEFT, i < 2 ? 3 : 2),
      { turn: 34, shrink: 0.74 },
    );
  }),
  // The mouth. What burns far down in it is the one light on the body.
  orb([0, 0.02, 0.18], [0.44, 0.84, 0.3], "liver"),
  {
    ...throat(0, 0.02, 0.27, 0.34),
    scale: [0.32, 0.7, 0.2],
  },
  ...gash(7, [0, 0.02, 0.38], [0.17, 0.36]),
];

/** A bird's leg, held ready, and its talons. */
const perched = (root: Spot, heading: number): PartDef[] => {
  const knee = step(root, heading + 18, 0.3);
  const leg: Arm = [root, knee, step(knee, heading - 62, 0.28)];
  const moves: Moves = { path: [0.05, 0.07], grip: 0.8, grasp: [0.5, 0.2] };
  return [
    ...bones(leg, 0.13, "starved", "bone", moves),
    ...talons(leg, moves, { size: 0.24, thick: 0.2 }, "fang"),
  ].map((p) => ({ ...p, mirror: true }));
};

/** Byakhee: neither crow nor wasp. A beak, a thin waist and a hooked sting. */
const BYAKHEE: PartDef[] = [
  ...batWings({
    at: [-0.12, 0.08, -0.12],
    heading: 246,
    span: 1.3,
    fingers: 4,
    spread: 70,
    torn: 0.25,
    swing: 0.34,
  }),
  orb([0, 0.16, 0], [0.42, 0.56, 0.42], "flesh"),
  orb([0, 0.56, 0.06], [0.34, 0.4, 0.34], "bone"),
  spoke(HEX(0.05), [0.17, 0.5, 0.17], 0, 0.66, "fang", { z: 0.06 }),
  ...eye(0.13, 0.6, 0.18, 0.1, { mirror: true, iris: "ichor" }),
  ...[0, 1, 2, 3].map((i) =>
    orb(
      [0, -0.2 - i * 0.19, 0],
      [0.34 - i * 0.05, 0.25, 0.32 - i * 0.04],
      i % 2 ? "bone" : "flesh",
    ),
  ),
  ...limb({
    at: [0, -0.82, 0],
    heading: 180,
    curl: 24,
    joints: 5,
    length: 0.62,
    width: 0.13,
    color: "carapace",
    tip: "fang",
    swing: 0.3,
  }),
  ...[38, 82].flatMap((h, i) => perched([0.14, 0.24 - i * 0.2, 0.1], h)),
];

// --- Father Dagon and his people --------------------------------------------------

/** He clings, then he swims. */
const CLINGS: Extra = { maxLevel: 2 };
const SWIMS: Extra = { minLevel: 3 };

interface Web {
  heading: number;
  span: number;
  spread: number;
}

/** Skin between bones, open about `heading`: a hand or the end of a tail. It
 * turns with what it grows on. */
const web = (
  [x, y, z]: Spot,
  { heading, span, spread }: Web,
  rig: RigDef,
  e: Extra,
): PartDef[] =>
  [true, false].map((skin) => ({
    prim: {
      kind: "wing",
      span,
      fingers: 4,
      spread: spread * RAD,
      torn: 0.1,
      skin,
    },
    scale: [1, 1, 1],
    rot: [0, 0, 0 - (heading - spread / 2) * RAD],
    pos: [x, y, skin ? z : z + 0.02],
    color: skin ? "pallor" : "slate",
    tip: skin ? "liver" : "bone",
    rig,
    ...extra(e),
  }));

/** A heavy arm, a fin along the forearm, and a hand with skin between its
 * fingers. */
const finned = (
  arm: Arm,
  w: number,
  look: Pick<HandLook, "size" | "heading" | "thumb">,
  moves: Moves,
  e: Extra,
): PartDef[] => {
  const [from, elbow, wrist] = arm;
  const out = Math.sign(elbow[0]) * w * 0.4;
  const beside = ([x, y, z]: Spot): Spot => [x + out, y, z - 0.06];
  const fin = bone(
    beside(elbow),
    beside(between(elbow, wrist, 0.8)),
    w * 0.62,
    "liver",
  );
  return [
    ...bones(arm, w, "strong", "slate", moves),
    ...hangOn(arm, moves, "upper", [
      orb(from, [w * 1.3, w * 1.3, w * 1.1], "slate"),
    ]),
    ...hangOn(arm, moves, "fore", [
      { ...fin, scale: [fin.scale[0], fin.scale[1], 0.05] },
    ]),
    ...hand(arm, moves, {
      color: "slate",
      nail: "bone",
      web: "liver",
      claw: 0.28,
      thick: 0.115,
      spread: 1.35,
      ...look,
    }),
  ].map((p) => ({ ...p, ...extra(e) }));
};

/** Old stone that somebody cut: drums that do not quite stand on each other,
 * with a sign on each, broken off at the end. */
const pillar = (): PartDef[] => [
  ...(
    [
      [-1.66, 0.66, 0.44, -3],
      [-1.2, 0.6, 0.48, 3],
      [-0.7, 0.64, 0.52, -1],
      [0.8, 0.6, 0.56, 2],
    ] as const
  ).flatMap(([y, wide, tall, turn], i): PartDef[] => [
    {
      prim: SLAB(0.94, 0.94, 0.12),
      scale: [wide, tall, 0.5],
      rot: [0, 0, turn * RAD],
      pos: [turn * 0.008, y, -0.36],
      color: "hide",
      ...CLINGS,
    },
    ...(i === 2 ? [] : [-0.13, 0.13]).flatMap((x, k) =>
      SIGNS[Math.min(i, 2) * 2 + k].map(
        ([across, out, length, tilt]): PartDef => ({
          prim: SLAB(1, 1),
          scale: [0.035, length * 1.3, 0.05],
          rot: [0, 0, 0 - tilt * RAD],
          pos: [x + across * 1.2, y + out * 1.3 + (i === 3 ? 0.12 : 0), -0.1],
          color: "rune",
          ...CLINGS,
        }),
      ),
    ),
  ]),
  ...[
    [-0.16, 1.1, 14, 0.24],
    [0.12, 1.18, -20, 0.36],
  ].map(
    ([x, y, turn, tall]): PartDef => ({
      prim: HEX(0.2),
      scale: [0.28, tall, 0.4],
      rot: [0, 0, turn * RAD],
      pos: [x, y, -0.36],
      color: "hide",
      ...CLINGS,
    }),
  ),
];

/** One arm holds the pillar, and the other throws. */
const HOLD: Arm = [
  [-0.42, -0.12, 0.08],
  [-1.06, -0.5, 0.04],
  [-0.4, -1.04, 0.1],
];
const THROW: Arm = [
  [0.42, -0.12, 0.1],
  [1.1, -0.42, 0.12],
  [1.3, 0.24, 0.2],
];
/** Folded back, to swim. */
const STROKE: Arm = [
  [0.4, -0.1, 0.04],
  [0.78, -0.62, 0.02],
  [0.56, -1.12, 0],
];
const COIL: Limb = {
  at: [0.04, -0.46, 0.06],
  heading: 124,
  curl: 30,
  joints: 8,
  length: 2.1,
  width: 0.56,
  lift: -0.09,
  color: "slate",
  swing: 0.08,
  supple: true,
  ...CLINGS,
};
const TAIL: Limb = {
  at: [0, -0.5, -0.1],
  heading: 180,
  curl: 3,
  joints: 4,
  length: 1.44,
  width: 0.74,
  color: "slate",
  swing: 0.3,
  ...SWIMS,
};

/** The end of a tail, as wide as `spread`. */
const fluke = (tail: Limb, span: number, spread: number): PartDef[] => {
  const heading = tail.heading + tail.curl * tail.joints;
  const end = alongLimb(tail, 0.94);
  const { rig } = carried(tail, 1, [...end], [0, 0, 0], "slate");
  return web([...end], { heading, span, spread }, rig as RigDef, tail);
};

/** Two rows of needles in an open mouth. Uneven, or they look machined. */
const gape = (n: number, [x, y, z]: Spot, [rx, ry]: [number, number]) =>
  Array.from({ length: n }, (_, i) => (2 * (i + 0.5)) / n - 1).flatMap(
    (t, i): PartDef[] =>
      [-1, 1].map((side) => {
        const long = i % 2 === (side > 0 ? 0 : 1) ? 0.15 : 0.1;
        const root = side * ry * Math.sqrt(1 - t * t);
        return {
          prim: HEX(0.1),
          scale: [0.05, long, 0.05],
          rot: [0, 0, side > 0 ? Math.PI : 0],
          pos: [x + t * rx, y + root - (side * long) / 2, z],
          color: "bone",
          ...SWIMS,
        };
      }),
  );

/** Father Dagon: a giant of the deep, frog in the face and fish behind. He holds
 * a carved pillar with one arm and his tail, and throws with the other hand.
 * Then he lets go, folds his arms back, opens his mouth and swims. */
const DAGON: PartDef[] = [
  ...pillar(),
  ...limb(COIL),
  ...limb(TAIL),
  ...fluke(TAIL, 0.84, 130),
  orb([0, -0.24, 0.04], [0.92, 1, 0.66], "slate"),
  orb([0, -0.62, 0.02], [0.8, 1.3, 0.64], "slate", SWIMS),
  // The spines of his back.
  ...[-0.86, -0.64, -0.42, -0.2, 0.02].map(
    (y, i): PartDef => ({
      prim: HEX(0.1),
      scale: [0.1, 0.36 - Math.abs(i - 2) * 0.05, 0.12],
      rot: [0, 0, Math.PI],
      pos: [0, y, 0.4 - Math.abs(i - 3) * 0.05],
      color: "bone",
    }),
  ),
  // A frog's head: broad, flat, and its eyes break the outline.
  orb([0, 0.36, 0.14], [1.16, 0.7, 0.6], "slate"),
  orb([0.42, 0.26, 0.28], [0.46, 0.5, 0.42], "slate", { mirror: true }),
  ...eye(0.46, 0.28, 0.45, 0.21, { mirror: true, pupil: "bar" }),
  // Wide loose lips.
  orb([0, 0.6, 0.28], [1, 0.26, 0.34], "pallor"),
  orb([0, 0.69, 0.42], [0.8, 0.08, 0.2], "hollow", CLINGS),
  orb([0, 0.79, 0.26], [0.78, 0.24, 0.32], "pallor", CLINGS),
  // The mouth, open.
  orb([0, 0.88, 0.2], [0.9, 0.5, 0.36], "pallor", SWIMS),
  orb([0, 0.82, 0.34], [0.72, 0.36, 0.24], "hollow", SWIMS),
  ...gape(9, [0, 0.82, 0.44], [0.34, 0.17]),
  ...finned(
    HOLD,
    0.36,
    { size: 0.72, heading: 74, thumb: 1 },
    { path: [0.02, 0.03], holds: true, grasp: [0.7, 0.12] },
    CLINGS,
  ),
  ...finned(
    THROW,
    0.36,
    { size: 0.84, heading: 4, thumb: -1 },
    { path: [0.14, 0.16], grip: 0.9, grasp: [0.3, 0.16] },
    CLINGS,
  ),
  ...finned(
    STROKE,
    0.33,
    { size: 0.8, heading: 190, thumb: 1 },
    { path: [0.14, 0.2], grasp: [0.15, 0.1] },
    { ...SWIMS, mirror: true },
  ),
];

/** A Deep One: what is left of a crewman, bent like a frog. It reaches with both
 * hands, and its feet trail. */
const DEEPONE: PartDef[] = [
  orb([0, -0.14, 0], [0.6, 0.94, 0.5], "slate"),
  orb([0, -0.04, 0.16], [0.4, 0.62, 0.36], "carapace"),
  orb([0, 0.44, 0.1], [0.72, 0.5, 0.44], "slate"),
  ...eye(0.28, 0.42, 0.26, 0.17, { mirror: true, pupil: "round" }),
  orb([0, 0.64, 0.14], [0.52, 0.15, 0.24], "pallor"),
  ...finned(
    [
      [0.24, 0.1, 0.02],
      [0.78, 0.22, 0.04],
      [0.56, 0.84, 0.08],
    ],
    0.21,
    { size: 0.56, heading: -10, thumb: -1 },
    { path: [0.14, 0.14], grip: 0.8, grasp: [0.25, 0.2] },
    { mirror: true },
  ),
  ...finned(
    [
      [0.16, -0.48, 0],
      [0.54, -0.72, 0],
      [0.26, -1.14, 0],
    ],
    0.25,
    { size: 0.54, heading: 168, thumb: 1 },
    { path: [0.1, 0.14], grasp: [0.1, 0.1] },
    { mirror: true },
  ),
];

// --- the Hound of Tindalos ----------------------------------------------------------

/** One lean body, then one of a pack with all of its edges open. */
const FOLDED: Extra = { maxLevel: 2 };
const OPENED: Extra = { minLevel: 3 };

/** A blade from joint to joint: `w` wide at the first, a point at the second.
 * It has a ridge and no round side, like all of this body. */
const shard = (
  a: Spot,
  b: Spot,
  w: number,
  color: PaletteKey,
  e: Extra & { end?: number; deep?: number; rig?: RigDef } = {},
): PartDef => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const [end, deep] = [e.end ?? 0.06, e.deep ?? 0.7];
  return {
    prim: SLAB(end, end),
    scale: [w * Math.SQRT1_2, Math.hypot(dx, dy), w * Math.SQRT1_2 * deep],
    rot: [0, 45 * RAD, 0 - Math.atan2(dx, dy)],
    pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
    color,
    ...(e.rig ? { rig: e.rig } : {}),
    ...extra(e),
  };
};

/** A leg of three blades and three claws. It runs: the heel goes round and the
 * knee follows. */
const shank = (
  [hip, knee, heel, claw]: readonly [Spot, Spot, Spot, Spot],
  w: number,
  phase: number,
  e: Extra,
): PartDef[] => {
  const leg: Arm = [hip, knee, heel];
  const moves: Moves = {
    phase,
    path: [0.05, 0.13],
    grasp: [0.1, 0.16],
    grip: 0.25,
  };
  const toes = between(heel, claw, 0.45);
  const look = {
    size: Math.hypot(claw[0] - toes[0], claw[1] - toes[1]) * 1.5,
    heading: headingOf(heel, claw),
    thick: 0.2,
  };
  return [
    ...hangOn(leg, moves, "upper", [
      shard(hip, between(hip, knee, 1.2), w * 1.7, "pitch"),
    ]),
    ...hangOn(leg, moves, "fore", [
      shard(knee, heel, w * 1.05, "pitch", { end: 0.5 }),
    ]),
    ...hangOn(leg, moves, "hand", [
      shard(heel, between(heel, claw, 0.55), w * 0.8, "pitch", { end: 0.7 }),
    ]),
    ...talons(leg, moves, look, "bone", toes),
  ].map((p) => ({ ...p, ...extra(e), mirror: true }));
};

/** The Hound, at full stretch: a long head with its ears laid back, a deep chest
 * and next to no waist. It is ridges, blades and a needle of a tongue. */
const HOUND: PartDef[] = [
  // Chest, waist and haunch: three splinters, none of them quite in line.
  shard([0, 0.36, 0.06], [0, -0.5, 0.1], 0.6, "pitch", { end: 0.1 }),
  shard([0, -0.66, 0.06], [0, 0.04, 0.08], 0.44, "pitch", { end: 0.14 }),
  shard([0, 0.24, 0.12], [0, 0.84, 0.18], 0.24, "pitch", { end: 0.7 }),
  ...[0.3, 0.12, -0.06, -0.24, -0.42].map((y, i) =>
    shard([0, y + 0.1, 0.26], [0, y - 0.2, 0.36], 0.1 + (i % 2) * 0.03, "bone"),
  ),
  // The skull is the head of an arrow, with two slits in it. The ears are its barbs.
  shard([0, 0.7, 0.2], [0, 1.44, 0.14], 0.52, "pitch", { end: 0.16 }),
  shard([0.15, 0.82, 0.22], [0.46, 0.34, 0.26], 0.2, "carapace", {
    mirror: true,
  }),
  shard([0.05, 1.06, 0.34], [0.15, 0.86, 0.32], 0.06, "gleam", {
    mirror: true,
  }),
  // Ribs that stand off the chest.
  ...[0.02, -0.14, -0.3].map((y, i) =>
    shard([0.1, y, 0.1], [0.32 - i * 0.04, y - 0.24, 0.12], 0.07, "bone", {
      mirror: true,
    }),
  ),
  // The tail goes one way and then the other.
  shard([0, -0.6, 0.02], [0.1, -1.0, 0], 0.13, "pitch", { end: 0.5 }),
  shard([0.11, -0.94, 0], [-0.08, -1.3, 0], 0.09, "pitch", { end: 0.5 }),
  shard([-0.08, -1.25, 0], [0.06, -1.76, 0], 0.06, "bone"),
  // Folded: the mouth is shut round the needle, and the legs lie along the body.
  shard([0, 1.36, 0.08], [0, 1.8, 0.06], 0.045, "gleam", FOLDED),
  ...shank(
    [
      [0.22, 0.2, 0.02],
      [0.4, 0.52, 0],
      [0.36, 0.9, 0],
      [0.32, 1.3, 0],
    ],
    0.15,
    0,
    FOLDED,
  ),
  ...shank(
    [
      [0.1, -0.44, 0.02],
      [0.36, -0.78, 0],
      [0.26, -1.12, 0],
      [0.32, -1.56, 0],
    ],
    0.18,
    1.6,
    FOLDED,
  ),
  // Open: the jaw comes apart, the hackles stand up, and it is at a gallop.
  shard([0.06, 0.96, 0.12], [0.36, 1.64, 0.1], 0.22, "bone", {
    ...OPENED,
    mirror: true,
  }),
  shard([0, 1.1, 0.06], [0, 2, 0.04], 0.06, "gleam", OPENED),
  ...shank(
    [
      [0.22, 0.2, 0.02],
      [0.5, 0.48, 0],
      [0.5, 0.94, 0],
      [0.64, 1.42, 0],
    ],
    0.18,
    0,
    OPENED,
  ),
  ...shank(
    [
      [0.1, -0.44, 0.02],
      [0.44, -0.76, 0],
      [0.38, -1.18, 0],
      [0.56, -1.7, 0],
    ],
    0.2,
    1.6,
    OPENED,
  ),
  ...[
    [0.34, 0.54, -0.12],
    [0.16, 0.47, -0.4],
    [-0.02, 0.38, -0.68],
  ].map(([y, x, end]) =>
    shard([0.06, y, 0.24], [x, end, 0.4], 0.2, "carapace", {
      ...OPENED,
      mirror: true,
    }),
  ),
];

// --- the Piper of Azathoth ----------------------------------------------------------

/** It plays. Then the flute is broken, and it plays on with what is left. */
const PLAYS: Extra = { maxLevel: 2 };
const BROKEN: Extra = { minLevel: 3 };

/** A paw on the flute, `y` along it. Its fingers lie over the holes and play. No
 * two arms bend alike, or they make a ladder. */
const holds = (
  side: 1 | -1,
  y: number,
  [ex, ey]: readonly [number, number],
  root: number,
): PartDef[] => {
  const arm: Arm = [
    [side * 0.46, root, 0.14],
    [side * ex, ey, 0.22],
    [side * 0.25, y, 0.42],
  ];
  const moves: Moves = {
    path: [0.015, 0.05],
    phase: y * 5,
    holds: true,
    grasp: [0.75, 0.5],
  };
  return [
    ...bones(arm, 0.17, "starved", "pallor", moves),
    ...hand(arm, moves, {
      size: 0.31,
      heading: side * -84,
      thumb: side,
      color: "pallor",
      nail: "bone",
      thick: 0.12,
    }),
  ].map((p) => ({ ...p, ...PLAYS }));
};

/** What the paws do with no flute to hold: they snatch at the air. */
const clutch = (arm: Arm): PartDef[] => {
  const moves: Moves = { path: [0.14, 0.18], grip: 0.9, grasp: [0.4, 0.4] };
  return [
    ...bones(arm, 0.17, "starved", "pallor", moves),
    ...hand(arm, moves, {
      size: 0.5,
      thumb: -1,
      color: "pallor",
      nail: "bone",
      claw: 0.42,
      thick: 0.11,
      spread: 1.25,
    }),
  ].map((p) => ({ ...p, ...BROKEN, mirror: true }));
};

const PIPER: PartDef[] = [
  // A heap that was never meant to have a shape.
  orb([0, -0.22, 0], [1.72, 1.36, 0.8], "slate"),
  orb([0.5, -0.5, 0.06], [0.98, 0.94, 0.66], "flesh", { mirror: true }),
  orb([0.1, -0.86, 0], [1.1, 0.7, 0.56], "slate"),
  orb([0, 0.26, 0.16], [1.12, 0.72, 0.62], "slate"),
  // Warts, each with a hole in it.
  ...(
    [
      [-0.5, -0.12, 0.36, 0.2],
      [0.34, -0.36, 0.42, 0.26],
      [-0.2, -0.56, 0.4, 0.3],
      [0.66, -0.7, 0.32, 0.18],
      [-0.68, -0.6, 0.32, 0.22],
      [0.16, -0.98, 0.26, 0.2],
    ] as const
  ).flatMap(([x, y, z, r]) => [
    orb([x, y, z], [r, r, r * 0.7], "pallor"),
    orb([x, y, z + r * 0.26], [r * 0.4, r * 0.4, r * 0.3], "hollow"),
  ]),
  // Stubs of legs under it, that never carried it.
  ...[104, 142].flatMap((heading, i) =>
    limb({
      at: [0.7 - i * 0.3, -0.5 - i * 0.36, -0.06],
      heading,
      curl: -24,
      joints: 4,
      length: 0.8,
      width: 0.4,
      color: "slate",
      tip: "bone",
      swing: 0.14,
      barbs: 0,
      mirror: true,
    }),
  ),
  // The face is a pair of lips. Its cheeks are full.
  orb([0.34, 0.42, 0.24], [0.5, 0.46, 0.44], "pallor", { mirror: true }),
  orb([0, 0.62, 0.3], [0.38, 0.24, 0.3], "flesh", PLAYS),
  // The flute: one long bone, with cold light in each of its holes.
  {
    prim: HEX(0.72),
    scale: [0.17, 1.5, 0.17],
    pos: [0, 1.36, 0.34],
    color: "ivory",
    ...PLAYS,
  },
  orb([0, 2.1, 0.34], [0.3, 0.16, 0.26], "bone", PLAYS),
  ...[0.92, 1.16, 1.4, 1.64, 1.88].map((y) =>
    orb([0, y, 0.47], [0.09, 0.1, 0.08], "gleam", PLAYS),
  ),
  ...holds(1, 1.0, [0.74, 0.72], 0.34),
  ...holds(-1, 1.18, [1.02, 0.62], 0.3),
  ...holds(1, 1.36, [1.2, 0.94], 0.1),
  ...holds(-1, 1.58, [0.92, 1.24], 0.16),
  ...holds(1, 1.8, [1.0, 1.5], 0),
  ...holds(-1, 1.94, [1.34, 1.3], -0.14),
  // Broken: a stump in a mouth that is open now, and the paws have let go.
  orb([0, 0.62, 0.26], [0.86, 0.6, 0.4], "flesh", BROKEN),
  orb([0, 0.66, 0.4], [0.62, 0.4, 0.24], "hollow", BROKEN),
  ...[-0.24, -0.08, 0.1, 0.26].map(
    (x, i): PartDef => ({
      prim: HEX(0.1),
      scale: [0.07, 0.2 + (i % 2) * 0.08, 0.07],
      rot: [0, 0, Math.PI],
      pos: [x, 0.82, 0.48],
      color: "bone",
      ...BROKEN,
    }),
  ),
  {
    prim: HEX(0.3),
    scale: [0.17, 0.62, 0.17],
    rot: [0, 0, 14 * RAD],
    pos: [-0.06, 0.98, 0.46],
    color: "ivory",
    ...BROKEN,
  },
  orb([-0.08, 1.02, 0.56], [0.09, 0.12, 0.07], "gleam", BROKEN),
  // The cheeks have burst up into sacs.
  orb([0.66, 0.46, 0.2], [0.72, 0.72, 0.5], "membrane", {
    ...BROKEN,
    mirror: true,
  }),
  ...(
    [
      [0.3, 1.16, 0.96, 1.52, 0.5],
      [0.06, 1.42, 0.5, 1.86, -0.06],
      [-0.2, 1.36, -0.12, 1.7, -0.72],
    ] as const
  ).flatMap(([root, ex, ey, hx, hy]) =>
    clutch([
      [0.5, root, 0.1],
      [ex, ey, 0.16],
      [hx, hy, 0.24],
    ]),
  ),
];

/** One limb of a dancer, thrown wide by the note. */
const flung = (arm: Arm, phase: number, size: number): PartDef[] => {
  const moves: Moves = { path: [0.2, 0.2], phase, grasp: [0.2, 0.3] };
  return [
    ...bones(arm, 0.17, "starved", "pallor", moves),
    ...hand(arm, moves, {
      size,
      thumb: arm[1][0] > 0 ? -1 : 1,
      color: "pallor",
      nail: "bone",
      thick: 0.12,
      spread: 1.2,
    }),
  ];
};

/** A dancer: a thin thing with no face, thrown round by the note. One side is
 * thrown up and the other down, so it spins. */
const DANCER: PartDef[] = [
  flesh(
    [0, -0.62, 0],
    [0, 0.56, 0],
    [0.1, 0.17, 0.09, 0.15, 0.2, 0.07],
    "pallor",
    0.8,
  ),
  orb([0, 0.74, 0.04], [0.25, 0.42, 0.26], "bone"),
  orb([0, 0.12, 0.07], [0.26, 0.3, 0.2], "flesh"),
  ...[0.02, 0.14, 0.26].map((y) =>
    orb([0.1, y, 0.1], [0.16, 0.05, 0.08], "bone", { mirror: true }),
  ),
  ...flung(
    [
      [0.15, 0.36, 0],
      [0.56, 0.62, 0.03],
      [0.4, 1.06, 0.06],
    ],
    0,
    0.4,
  ),
  ...flung(
    [
      [-0.15, 0.36, 0],
      [-0.52, 0.1, 0.03],
      [-0.92, 0.3, 0.06],
    ],
    2.1,
    0.4,
  ),
  ...flung(
    [
      [0.09, -0.54, 0],
      [0.5, -0.74, 0.03],
      [0.5, -1.22, 0],
    ],
    4,
    0.32,
  ),
  ...flung(
    [
      [-0.09, -0.54, 0],
      [-0.3, -1, 0.03],
      [-0.72, -1.24, 0],
    ],
    5.3,
    0.32,
  ),
];

/** The Mi-Go in its two forms: at work with its wings shut, and in flight. */
const PICKS: Extra = { maxLevel: 2 };
const FLIES: Extra = { minLevel: 3 };

/** A head with no face: short feelers, folded to a ball. Its light is cold, and
 * then it burns. */
const feelers = (y: number, r: number, tip: PaletteKey, e: Extra): PartDef[] =>
  [...Array(11).keys()].flatMap((i) =>
    limb({
      at: [
        Math.sin(i * 2.4) * r * 0.42,
        y + Math.cos(i * 2.4) * r * 0.42,
        0.34 + (i % 3) * 0.05,
      ],
      heading: (i * 360 * 0.382) % 360,
      curl: i % 2 ? 40 : -40,
      joints: 4,
      length: r * 1.15,
      width: 0.11,
      supple: true,
      color: "pallor",
      tip,
      swing: 0.24,
      ...e,
    }),
  );

/** A pair of thin wings of bare skin. */
const skins = (w: Omit<Parameters<typeof batWings>[0], "torn">): PartDef[] =>
  batWings({ ...w, torn: 0.06 }).map((p) => ({
    ...p,
    color: p.color === "carapace" ? "flesh" : "pallor",
    tip: "pallor",
  }));

/** A crab's leg, in two pieces of shell and a point. */
const crabLeg = (
  root: Spot,
  heading: number,
  long: number,
  w: number,
  path: number,
): { arm: Arm; moves: Moves; parts: PartDef[] } => {
  const elbow = step(root, heading + 14, long * 0.46, 0.08);
  const arm: Arm = [root, elbow, step(elbow, heading - 44, long * 0.42, -0.06)];
  const moves: Moves = { path: [path * long, path * long], grip: 0.4 };
  return { arm, moves, parts: bones(arm, w, "shelled", "pallor", moves) };
};

const pointed = (...leg: Parameters<typeof crabLeg>): PartDef[] => {
  const { arm, moves, parts } = crabLeg(...leg);
  const [, heading, long, w] = leg;
  const tip = step(arm[2], heading - 78, long * 0.32);
  return [
    ...parts,
    ...hangOn(arm, moves, "hand", [stick(arm[2], tip, w * 0.42, 0.05, "bone")]),
  ].map((p) => ({ ...p, mirror: true }));
};

/** The pair that cuts: a swollen hand with one fixed blade and one that shuts
 * on it. */
const pincer = (...leg: Parameters<typeof crabLeg>): PartDef[] => {
  const { arm, moves, parts } = crabLeg(...leg);
  const h = headingOf(arm[1], arm[2]);
  const [, , long, w] = leg;
  const palm = step(arm[2], h, long * 0.24);
  const blade = (side: 1 | -1, size: number): PartDef[] =>
    limb({
      at: step(palm, h + side * 90, w * 0.34),
      heading: h + side * 30,
      curl: side * -17,
      joints: 4,
      length: long * size,
      width: w * 0.95,
      barbs: 5,
      color: "bone",
      tip: "fang",
    });
  return [
    ...parts,
    ...hangOn(arm, moves, "hand", [
      flesh(
        arm[2],
        palm,
        [0.2, 0.52, 0.74, 0.7, 0.4].map((r) => r * w),
        "pallor",
        0.7,
      ),
      ...blade(1, 0.44),
      ...blade(-1, 0.34),
    ]),
  ].map((p) => ({ ...p, mirror: true }));
};

const MIGO: PartDef[] = [
  // The shell of a crab, in rings that get smaller to its tail.
  orb([0, 0.12, 0.06], [1.02, 0.86, 0.72], "pallor"),
  orb([0, -0.3, 0.02], [0.92, 0.6, 0.64], "slate"),
  orb([0, -0.62, 0], [0.74, 0.5, 0.54], "pallor"),
  orb([0, -0.9, -0.02], [0.54, 0.42, 0.42], "slate"),
  orb([0, -1.12, -0.04], [0.34, 0.34, 0.3], "pallor"),
  // A seam and knobs along the back.
  ...[0.22, -0.1, -0.4, -0.7].map((y, i) =>
    orb([0.2 - i * 0.03, y, 0.36 - i * 0.05], [0.17, 0.2, 0.14], "bone", {
      mirror: true,
    }),
  ),
  orb([0, 0.62, 0.2], [0.62, 0.56, 0.5], "flesh"),
  ...feelers(0.66, 0.42, "gleam", PICKS),
  ...feelers(0.66, 0.5, "ichor", FLIES),
  // Many pairs of legs. Those in front have the wreck, and the rest are tucked.
  ...pincer([0.4, 0.34, 0.1], 44, 1.16, 0.3, 0.07),
  ...pointed([0.46, 0.08, 0.06], 78, 1.14, 0.22, 0.06),
  ...pointed([0.44, -0.24, 0.02], 108, 1.0, 0.19, 0.07),
  ...pointed([0.36, -0.56, -0.02], 136, 0.84, 0.16, 0.08),
  ...skins({
    at: [0.1, 0.1, -0.16],
    heading: 150,
    span: 1.5,
    fingers: 4,
    spread: 34,
    swing: 0.08,
    ...PICKS,
  }),
  ...skins({
    at: [0.1, 0.1, -0.16],
    heading: 62,
    span: 1.9,
    fingers: 6,
    spread: 96,
    swing: 0.3,
    ...FLIES,
  }),
  ...skins({
    at: [0.1, -0.4, -0.2],
    heading: 128,
    span: 1.5,
    fingers: 4,
    spread: 58,
    swing: 0.3,
    phase: 0.9,
    ...FLIES,
  }),
];

/** One that has only now come off the big one. */
const BUD: PartDef[] = [
  orb([0, 0, 0], [0.72, 0.86, 0.5], "pallor"),
  orb([0, -0.42, 0], [0.46, 0.5, 0.36], "slate"),
  ...feelers(0.5, 0.34, "gleam", {}),
  ...[52, 92, 130].flatMap((heading, i) =>
    pointed([0.3, 0.2 - i * 0.24, 0], heading, 0.8, 0.18, 0.12),
  ),
  ...skins({
    at: [0.06, 0, -0.12],
    heading: 84,
    span: 1.2,
    fingers: 4,
    spread: 80,
    swing: 0.5,
  }),
];

/** The same body in other pigments, so that a kind is known by its colour too.
 * Magenta stays out: it is the colour of a shot. */
const dye = (
  parts: PartDef[],
  to: Partial<Record<PaletteKey, PaletteKey>>,
): PartDef[] =>
  parts.map((p) => ({
    ...p,
    color: to[p.color] ?? p.color,
    ...(p.tip ? { tip: to[p.tip] ?? p.tip } : {}),
  }));

export const HORRORS = {
  mite: dye(MITE, { flesh: "liver", carapace: "liver" }),
  gaunt: GAUNT,
  fanshell: dye(FANSHELL, { flesh: "brine" }),
  mantle: dye(MANTLE, { flesh: "slate", carapace: "slate" }),
  bloom: dye(BLOOM, { flesh: "liver", carapace: "hide" }),
  whorl: dye(WHORL, { flesh: "carapace" }),
  cairn: dye(CAIRN, { flesh: "slate" }),
  gullet: dye(GULLET, { flesh: "liver" }),
  leech: dye(LEECH, { flesh: "kelp", carapace: "kelp" }),
  seer: dye(SEER, { flesh: "pallor" }),
  cantor: dye(CANTOR, { carapace: "hide" }),
  shoggoth: SHOGGOTH,
  darkyoung: DARK_YOUNG,
  byakhee: dye(BYAKHEE, { flesh: "hide", carapace: "liver" }),
  nightgaunt: dye(NIGHTGAUNT, { flesh: "slate", carapace: "slate" }),
  deepone: dye(DEEPONE, { slate: "kelp", carapace: "brine" }),
  dagon: DAGON,
  hound: HOUND,
  dancer: DANCER,
  piper: PIPER,
  bud: BUD,
  migo: MIGO,
  seraph: SERAPH,
  dreamer: DREAMER,
  elder: dye(ELDER, { flesh: "liver" }),
  chaos: CHAOS,
} as const satisfies Record<string, PartDef[]>;

export type HorrorId = keyof typeof HORRORS;
export const HORROR_IDS = Object.keys(HORRORS) as readonly HorrorId[];

/** Horrors that mutate across a fight; the rest have a single form. */
export const GREAT_HORRORS: readonly HorrorId[] = [
  "seraph",
  "dreamer",
  "elder",
  "chaos",
];

/** The mini-bosses: two forms each. */
export const LESSER_LORDS: readonly HorrorId[] = [
  "dagon",
  "hound",
  "piper",
  "migo",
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
  cantor: sway(0.08, 0.6, 0.3),
  shoggoth: sway(0.1, 0.6, 0),
  darkyoung: sway(0.06, 0.5, 0.2),
  byakhee: sway(0.12, 1.1, 0.1),
  nightgaunt: sway(0.12, 1.1, 0.1),
  deepone: sway(0.14, 1.2, 0.2),
  dagon: sway(0.06, 0.45, 0.1),
  hound: sway(0.05, 1.4, 0.8),
  dancer: sway(0.16, 1.6, 0.3),
  piper: sway(0.05, 0.5, 0.1),
  bud: sway(0.12, 1.4, 0.2),
  migo: sway(0.05, 0.7, 0.2),
  seraph: sway(0.07, 0.5, 0.2),
  dreamer: sway(0.07, 0.4, 0),
  elder: sway(0.06, 0.5, 0.1),
  // A king does not turn to look: his eyes do.
  chaos: { ...sway(0.06, 0.45, 0.1), turn: 0.25 },
};
