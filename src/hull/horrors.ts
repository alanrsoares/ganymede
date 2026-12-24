// Horror catalog: the hulls only hostiles fly on authored stages. Player hulls
// are machines grown over with bone; these are animals. They share the part
// grammar in hull/catalog.ts but break its rules on purpose: many eyes, no
// engines, radial and chiral bodies.
//
// The body announces the attack. A ten-way ring shooter wears ten petals, a
// spiral shooter is a pinwheel, a cross shooter has four mouths.

import type { ArticulationDef, PaletteKey, PartDef, PrimDef } from "./catalog";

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
  /** Colour of the last joint: a claw, sucker or lure. */
  tip?: PaletteKey;
}

/** A tapering chain of overlapping joints. The spine wave makes it swim. */
const limb = (l: Limb): PartDef[] => {
  const { at, heading, curl, joints, length, width, color, tip } = l;
  const step = length / joints;
  let [x, y, z] = at;
  return Array.from({ length: joints }, (_, i) => {
    const a = (heading + curl * i) * RAD;
    const w = width * (1 - (0.82 * i) / joints);
    const last = i === joints - 1;
    const part: PartDef = {
      prim: HEX(last ? 0.08 : 0.8),
      scale: [w, step * 1.45, w],
      rot: [0, 0, 0 - a],
      pos: [x + (Math.sin(a) * step) / 2, y + (Math.cos(a) * step) / 2, z],
      color: last && tip ? tip : color,
      ...extra(l),
    };
    x += Math.sin(a) * step;
    y += Math.cos(a) * step;
    z += l.lift ?? 0;
    return part;
  });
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

/** One part lying along `heading`, its base `r` out from (cx, cy). */
const spoke = (
  prim: PrimDef,
  scale: PartDef["scale"],
  heading: number,
  r: number,
  color: PaletteKey,
  o: { cy?: number; z?: number; pitch?: number; inward?: boolean } & Extra = {},
): PartDef => {
  const a = heading * RAD;
  const mid = r + scale[1] / 2;
  return {
    prim,
    scale,
    rot: [(o.pitch ?? 0) * RAD, 0, (o.inward ? Math.PI : 0) - a],
    pos: [Math.sin(a) * mid, (o.cy ?? 0) + Math.cos(a) * mid, o.z ?? 0],
    color,
    ...extra(o),
  };
};

/** Lidded eye: wet socket, glowing iris, black slit. */
const eye = (x: number, y: number, z: number, r: number, e: Extra = {}) => [
  orb([x, y, z - r * 0.25], [r * 1.5, r * 1.5, r], "maw", e),
  orb([x, y, z], [r, r, r], "eye", e),
  orb([x, y + r * 0.08, z + r * 0.42], [r * 0.2, r * 0.7, r * 0.3], "maw", e),
];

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
  {
    prim: SLAB(0.35, 0.5, 0.16),
    scale: [0.5, 0.85, 0.42],
    pos: [0, 0.2, 0],
    color: "bone",
  },
  orb([0, 0.55, -0.04], [0.32, 0.6, 0.26], "maw"),
  ...limb({
    at: [0.2, 0.4, 0.02],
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
      at: [0.1, -0.12 - i * 0.26, 0.04],
      heading: 95 + i * 12,
      curl: 22,
      joints: 3,
      length: 0.58 - i * 0.1,
      width: 0.12,
      color: "bone",
      tip: "fang",
      mirror: true,
    }),
  ),
];

/** Fanshell: a scalloped shield with five breathing siphons, one per bolt. */
const FANSHELL: PartDef[] = [
  ...radial(9, 0, (_, i) => [
    spoke(
      SLAB(1.5, 0.4, 0.08),
      [0.24, 0.92, 0.16],
      100 + i * 20,
      0.05,
      i % 2 ? "carapace" : "bone",
      { cy: 0.1, pitch: 8 },
    ),
  ]),
  orb([0, 0.12, 0.08], [0.85, 0.6, 0.5], "flesh"),
  ...[-60, -30, 0, 30, 60].flatMap((h) => [
    spoke(HEX(0.72), [0.2, 0.52, 0.2], h, 0.24, "flesh", { cy: 0.12, z: 0.06 }),
    spoke(HEX(0.8), [0.15, 0.1, 0.15], h, 0.72, "ichor", { cy: 0.12, z: 0.06 }),
  ]),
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

/** Mantle: a ray that sweeps the corridor under two torn wings. */
const MANTLE: PartDef[] = [
  {
    prim: SLAB(0.4, 0.4, 0.2),
    scale: [0.52, 1.1, 0.34],
    pos: [0, 0.2, 0.02],
    color: "flesh",
  },
  ...[0, 1, 2, 3].map(
    (i): PartDef => ({
      prim: SLAB(0.1, 0.4, 0.06),
      scale: [0.36, 1.32 - i * 0.2, 0.11],
      rot: [0, 0, -(74 + i * 17) * RAD],
      pos: [0.62 - i * 0.05, 0.3 - i * 0.2, 0.02 - i * 0.015],
      color: i % 2 ? "carapace" : "flesh",
      mirror: true,
    }),
  ),
  ...[0, 1, 2].map((i) =>
    orb([0.36 + i * 0.22, 0.26 + i * 0.03, 0.1], [0.1, 0.1, 0.08], "ichor", {
      mirror: true,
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
  ...radial(10, 18, (h) => [
    spoke(SLAB(0.12, 0.3, 0.12), [0.36, 0.72, 0.16], h, 0.34, "flesh", {
      pitch: 14,
    }),
  ]),
  ...radial(10, 0, (h) => [
    spoke(SLAB(0.2, 0.3, 0.1), [0.3, 0.5, 0.18], h, 0.3, "carapace", {
      z: 0.1,
      pitch: 22,
    }),
    spoke(HEX(0.3), [0.08, 0.16, 0.08], h, 0.84, "ichor", { z: 0.12 }),
  ]),
  orb([0, 0, 0.06], [0.86, 0.86, 0.5], "maw"),
  ...radial(12, 15, (h) => [
    spoke(SLAB(0.05, 0.05), [0.1, 0.24, 0.1], h, 0.2, "fang", {
      z: 0.28,
      inward: true,
    }),
  ]),
  ...eye(0, 0, 0.32, 0.3),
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
  ...radial(4, 0, (h) => [
    spoke(SLAB(0.62, 0.6, 0.18), [0.62, 0.62, 0.5], h, 0.3, "bone"),
    spoke(SLAB(0.8, 0.7, 0.1), [0.3, 0.22, 0.28], h, 0.76, "maw", { z: 0.06 }),
    spoke(HEX(0.5), [0.14, 0.16, 0.14], h, 0.84, "ichor", { z: 0.06 }),
    spoke(SLAB(0.05, 0.05), [0.1, 0.3, 0.1], h - 13, 0.84, "fang", { z: 0.08 }),
    spoke(SLAB(0.05, 0.05), [0.1, 0.3, 0.1], h + 13, 0.84, "fang", { z: 0.08 }),
  ]),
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
  orb([0, 0.34, 0.12], [0.84, 0.8, 0.46], "maw"),
  orb([0, 0.28, 0.2], [0.36, 0.44, 0.24], "ichor"),
  ...[-75, -50, -25, 0, 25, 50, 75].map((h) =>
    spoke(SLAB(0.04, 0.04), [0.17, 0.52, 0.17], h, 0.36, "fang", {
      cy: 0.26,
      z: 0.14,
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
      spoke(
        SLAB(0.05, 0.1),
        [0.1, 0.34 - i * 0.02, 0.07],
        112 + i * 6,
        w * 0.42,
        "bone",
        { cy: y, mirror: true },
      ),
      orb([0, y, w * 0.38], [0.11, 0.15, 0.1], "ichor"),
    ];
  }).flat(),
  orb([0, 0.84, 0.02], [0.78, 0.5, 0.6], "flesh"),
  orb([0, 0.98, 0.08], [0.52, 0.34, 0.46], "maw"),
  ...[-60, -36, -12, 12, 36, 60].map((h) =>
    spoke(SLAB(0.05, 0.05), [0.11, 0.3, 0.11], h, 0.16, "fang", {
      cy: 0.86,
      z: 0.1,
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
  ...[38, 88, 138].flatMap((h, i) =>
    [0, 1, 2, 3].map((k) =>
      spoke(
        SLAB(0.08, 0.3, 0.08),
        [0.2, 0.98 - k * 0.13, 0.08],
        h + k * 9,
        0.22,
        k % 2 ? "carapace" : "bone",
        { cy: 0.05, z: 0.08 - i * 0.05 - k * 0.02, mirror: true },
      ),
    ),
  ),
  {
    prim: SLAB(0.5, 0.5, 0.2),
    scale: [0.5, 1, 0.42],
    pos: [0, 0, 0.04],
    color: "flesh",
  },
  ...eye(0, 0.16, 0.3, 0.36),
  ...radial(8, 22.5, (h) => [
    spoke(SLAB(0.05, 0.05), [0.08, 0.2, 0.08], h, 0.24, "fang", {
      cy: 0.16,
      z: 0.24,
    }),
  ]),
  ...limb({
    at: [0.1, -0.4, 0],
    heading: 176,
    curl: 3,
    joints: 6,
    length: 0.7,
    width: 0.16,
    color: "sinew",
    mirror: true,
  }),
  // Second form: every wing opens an eye.
  ...[45, 95, 145].flatMap((h) =>
    eye(Math.sin(h * RAD) * 0.66, 0.05 + Math.cos(h * RAD) * 0.66, 0.16, 0.15, {
      mirror: true,
      minLevel: 3,
    }),
  ),
  // Last form: a burning halo.
  ...radial(16, 0, (h) => [
    spoke(SLAB(0.3, 0.5), [0.09, 0.26, 0.07], h, 0.98, "ichor", {
      cy: 0.05,
      z: -0.06,
      minLevel: 5,
    }),
  ]),
];

/** Dreamer: the sleeper under the ice, face first, beard of arms. */
const DREAMER: PartDef[] = [
  orb([0, -0.3, 0], [1.24, 1.2, 0.86], "flesh"),
  ...[0, 1, 2, 3].map((i) =>
    orb(
      [0, -0.26 - i * 0.19, 0.3 - i * 0.05],
      [0.86 - i * 0.14, 0.34, 0.42 - i * 0.05],
      i % 2 ? "carapace" : "bone",
    ),
  ),
  ...[0, 1, 2].flatMap((i) =>
    limb({
      at: [0.08 + i * 0.17, 0.16 - i * 0.07, 0.08],
      heading: 6 + i * 20,
      curl: i % 2 ? 13 : -9,
      joints: 7,
      length: 1 - i * 0.08,
      width: 0.25,
      color: "flesh",
      tip: "fang",
      mirror: true,
    }),
  ),
  ...[0, 1, 2].flatMap((i) =>
    eye(0.2 + i * 0.15, -0.02 - i * 0.17, 0.4 - i * 0.07, 0.19 - i * 0.03, {
      mirror: true,
    }),
  ),
  ...[0, 1, 2].flatMap((i) =>
    limb({
      at: [0.46, -0.34 - i * 0.2, 0],
      heading: 78 + i * 24,
      curl: -17,
      joints: 5,
      length: 0.85,
      width: 0.24,
      color: "carapace",
      tip: "fang",
      mirror: true,
    }),
  ),
  // Second form: the skull splits and light leaks out.
  ...[0, 1, 2, 3].map((i) =>
    orb([0, -0.22 - i * 0.2, 0.5 - i * 0.05], [0.14, 0.18, 0.12], "ichor", {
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

/** Maelstrom: a pupil the size of a ship inside a turning ring of teeth. */
const MAELSTROM: PartDef[] = [
  ...radial(8, 22.5, (h, i) =>
    limb({
      at: [Math.sin(h * RAD) * 0.5, Math.cos(h * RAD) * 0.5, -0.04],
      heading: h,
      curl: i % 2 ? 20 : 12,
      joints: 6,
      length: 0.88,
      width: 0.34,
      color: i % 2 ? "flesh" : "carapace",
      tip: "fang",
    }),
  ),
  ...radial(12, 0, (h) => [
    spoke(SLAB(0.7, 0.6, 0.14), [0.36, 0.3, 0.42], h, 0.42, "carapace", {
      z: 0.04,
    }),
  ]),
  orb([0, 0, 0.06], [1.02, 1.02, 0.6], "maw"),
  ...radial(16, 11, (h) => [
    spoke(SLAB(0.05, 0.05), [0.12, 0.28, 0.12], h, 0.3, "fang", {
      z: 0.3,
      inward: true,
    }),
  ]),
  ...eye(0, 0, 0.32, 0.5),
  // Second form: lesser eyes open along the ring.
  ...radial(6, 30, (h) =>
    eye(Math.sin(h * RAD) * 0.6, Math.cos(h * RAD) * 0.6, 0.27, 0.15, {
      minLevel: 3,
    }),
  ),
  // Last form: burning whips between the arms.
  ...radial(8, 0, (h) =>
    limb({
      at: [Math.sin(h * RAD) * 0.55, Math.cos(h * RAD) * 0.55, 0.04],
      heading: h,
      curl: -26,
      joints: 6,
      length: 0.95,
      width: 0.16,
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
): ArticulationDef => ({
  amp,
  freq: 3.4,
  speed,
  headStiff,
  segLen: 0,
});

export const HORROR_ARTICULATION: Record<HorrorId, ArticulationDef> = {
  mite: sway(0.2, 1.6, 0.3),
  gaunt: sway(0.12, 1.2, 0.1),
  fanshell: sway(0.06, 0.7, 0),
  mantle: sway(0.12, 0.9, 0.1),
  bloom: sway(0.05, 0.6, 0.6),
  whorl: sway(0.05, 0.8, 0.6),
  cairn: sway(0.03, 0.4, 0.4),
  gullet: sway(0.12, 1.1, 0),
  leech: sway(0.22, 1.5, 0.7),
  seer: sway(0.14, 0.7, 0),
  seraph: sway(0.07, 0.5, 0.2),
  dreamer: sway(0.07, 0.4, 0),
  maelstrom: sway(0.06, 0.5, 0.6),
};
