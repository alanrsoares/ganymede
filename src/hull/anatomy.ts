// Arms, legs and hands. A limb here has bones: an elbow or a knee, a wrist or an
// ankle, and fingers that bend from their knuckles. render/overlay/arms.ts moves
// them. A tentacle has none of this: see `limb` in horrors.ts.

import type {
  JointDef,
  PaletteKey,
  PartDef,
  PrimDef,
  RigDef,
  V3,
} from "./catalog";

const RAD = Math.PI / 180;

export type Spot = [number, number, number];
/** Shoulder, elbow and wrist, or hip, knee and ankle. */
export type Arm = readonly [Spot, Spot, Spot];

/** Between two spots: `t` is 0 at the first and 1 at the second. */
export const between = (a: Spot, b: Spot, t: number): Spot => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** From a spot, `far` along a heading in degrees. */
export const step = (
  [x, y, z]: Spot,
  h: number,
  far: number,
  rise = 0,
): Spot => [x + Math.sin(h * RAD) * far, y + Math.cos(h * RAD) * far, z + rise];

/** Degrees clockwise from the nose, from one spot to another. */
export const headingOf = (a: Spot, b: Spot): number =>
  Math.atan2(b[0] - a[0], b[1] - a[1]) / RAD;

const span = (a: Spot, b: Spot): { long: number; rot: V3 } => {
  const flat = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const rise = b[2] - a[2];
  return {
    long: Math.hypot(flat, rise),
    rot: [Math.atan2(rise, flat), 0, 0 - headingOf(a, b) * RAD],
  };
};

/** Flesh from spot to spot. `line` is its half widths, evenly spaced, and `flat`
 * its depth against its width. */
export const flesh = (
  a: Spot,
  b: Spot,
  line: readonly number[],
  color: PaletteKey,
  flat = 0.9,
): PartDef => {
  const { long, rot } = span(a, b);
  return {
    prim: {
      kind: "drape",
      length: long,
      line,
      open: [0, 0],
      deep: flat,
      folds: 0,
      fold: 0,
      sag: 0,
      torn: 0,
      from: 0,
      to: 1,
    },
    scale: [1, 1, 1],
    rot,
    pos: a,
    color,
  };
};

/** A straight piece from spot to spot, `w` wide and `taper` of that at its end.
 * It goes a little past both, so a bend has no gap. */
export const stick = (
  a: Spot,
  b: Spot,
  w: number,
  taper: number,
  color: PaletteKey,
  prim: PrimDef = { kind: "hex", taper },
): PartDef => {
  const { long, rot } = span(a, b);
  return {
    prim,
    scale: [w, long + w * 0.3, w],
    rot,
    pos: between(a, b, 0.5),
    color,
  };
};

const ball = (pos: Spot, w: number, color: PaletteKey): PartDef => ({
  prim: { kind: "orb" },
  scale: [w, w, w],
  pos,
  color,
});

/** How a limb with bones moves. */
export interface Moves {
  /** How far its wrist goes, across the body and along it. */
  path?: readonly [number, number];
  /** Its place in the cycle. Unset, where it is on the body picks one. */
  phase?: number;
  /** Share of a clench that draws it in to the shoulder. */
  grip?: number;
  /** 1, or -1 to trail the hand the other way. */
  swing?: number;
  holds?: boolean;
  grasp?: readonly [number, number];
}

export const rigOf = (
  [root, elbow, wrist]: Arm,
  m: Moves,
  on: JointDef["on"],
  finger?: JointDef["finger"],
): RigDef => {
  const [a, b] = [span(root, elbow).long, span(elbow, wrist).long];
  return {
    kind: "limb",
    pivot: [root[0], root[1]],
    length: a + b,
    phase: m.phase ?? (Math.abs(root[1] * 2.7 + wrist[1]) * 1.9) % 6.28,
    swing: m.swing ?? 1,
    grip: m.grip ?? 0.5,
    lag: 0,
    joint: {
      elbow: [elbow[0], elbow[1]],
      wrist: [wrist[0], wrist[1]],
      on,
      path: m.path ?? [0.05 * (a + b), 0.05 * (a + b)],
      ...(m.holds ? { holds: true } : {}),
      ...(m.grasp ? { grasp: m.grasp } : {}),
      ...(finger ? { finger } : {}),
    },
  };
};

/** Hang parts on one bone of a limb. */
export const hangOn = (
  arm: Arm,
  m: Moves,
  on: JointDef["on"],
  parts: readonly PartDef[],
): PartDef[] => parts.map((p) => ({ ...p, rig: rigOf(arm, m, on) }));

/** Half widths of the two bones of a limb, as shares of its width. */
export const BUILD = {
  /** Muscle at the shoulder and under the elbow, and a thin wrist. */
  strong: [
    [0.42, 0.56, 0.58, 0.44, 0.36],
    [0.36, 0.48, 0.42, 0.3, 0.24],
  ],
  /** Skin on bone: knobs at the joints and nothing between them. */
  starved: [
    [0.5, 0.36, 0.3, 0.3, 0.42],
    [0.44, 0.36, 0.28, 0.24, 0.3],
  ],
  /** The leg of a crab: each piece swells and is pinched at its end. */
  shelled: [
    [0.24, 0.52, 0.6, 0.5, 0.26],
    [0.24, 0.5, 0.44, 0.3, 0.16],
  ],
} as const;

/** Both bones of a limb, and the joints at their heads. */
export const bones = (
  arm: Arm,
  w: number,
  build: keyof typeof BUILD,
  color: PaletteKey,
  m: Moves,
): PartDef[] => {
  const [root, elbow, wrist] = arm;
  const [upper, fore] = BUILD[build].map((l) => l.map((r) => r * w));
  return [
    ...hangOn(arm, m, "upper", [
      ball(root, upper[0] * 2.1, color),
      flesh(root, elbow, upper, color),
      ball(elbow, w * 0.84, color),
    ]),
    ...hangOn(arm, m, "fore", [flesh(elbow, wrist, fore, color)]),
  ];
};

export interface HandLook {
  /** From the wrist to the tip of the longest finger. */
  size: number;
  /** Degrees clockwise from the nose. Unset, it goes on from the forearm. */
  heading?: number;
  /** The side of the thumb: 1 clockwise of the hand, -1 the other. */
  thumb?: 1 | -1;
  color: PaletteKey;
  /** The colour of the nails. */
  nail: PaletteKey;
  /** Width of a finger, as a share of the size. */
  thick?: number;
  /** How far the fingers stand apart: 1 is at rest. */
  spread?: number;
  /** Length of a nail, as a share of its finger. */
  claw?: number;
  /** Skin between the fingers, in this colour. */
  web?: PaletteKey;
}

/** Each finger: degrees off the hand, where its knuckle is, and its length. */
const FINGERS = [
  [23, 0.33, 0.6],
  [7, 0.37, 0.66],
  [-8, 0.35, 0.61],
  [-25, 0.3, 0.47],
] as const;

type Digit = { knuckle: Spot; h: number; long: number; beat: number };

/** One finger of two bones and a nail. It bends a little toward `lean`, so it
 * never looks like a rake. */
const digit = (
  arm: Arm,
  m: Moves,
  { knuckle, h, long, beat }: Digit,
  w: number,
  lean: number,
  { color, nail, claw = 0.34 }: HandLook,
): PartDef[] => {
  const rest = 1 - claw;
  const middle = step(knuckle, h, long * rest * 0.56);
  const end = step(middle, h + lean, long * rest * 0.44);
  const tip = step(end, h + lean * 2.4, long * claw);
  const rig = rigOf(arm, m, "hand", {
    knuckle: [knuckle[0], knuckle[1]],
    heading: h * RAD,
    length: long,
    beat,
  });
  return [
    stick(knuckle, middle, w * 1.1, 0.8, color),
    stick(middle, end, w * 1.02, 0.76, color),
    stick(end, tip, w * 0.84, 0.06, nail),
  ].map((p) => ({ ...p, rig }));
};

/** Skin from one finger to the next, cut back from their tips. */
const webbing = (
  arm: Arm,
  m: Moves,
  a: Digit,
  b: Digit,
  color: PaletteKey,
): PartDef => {
  const far = 0.66 * Math.min(a.long, b.long);
  const [p, q] = [step(a.knuckle, a.h, far), step(b.knuckle, b.h, far)];
  const [root, end] = [between(a.knuckle, b.knuckle, 0.5), between(p, q, 0.5)];
  const wide = (u: Spot, v: Spot) => Math.hypot(u[0] - v[0], u[1] - v[1]);
  const base = wide(a.knuckle, b.knuckle);
  const h = headingOf(root, end);
  return {
    ...stick(root, end, 1, 1, color, {
      kind: "slab",
      tx: wide(p, q) / base,
      tz: 0.5,
    }),
    scale: [base, wide(root, end), 0.03],
    rig: rigOf(arm, m, "hand", {
      knuckle: [root[0], root[1]],
      heading: h * RAD,
      length: 0.5 * (a.long + b.long),
      beat: 0.5 * (a.beat + b.beat),
    }),
  };
};

/** A hand at the end of an arm: a palm, four fingers of four lengths, and a
 * thumb that stands against them. */
export const hand = (arm: Arm, m: Moves, look: HandLook): PartDef[] => {
  const [, elbow, wrist] = arm;
  const { size, color, thumb = 1, spread = 1, thick = 0.1 } = look;
  const h = look.heading ?? headingOf(elbow, wrist);
  const w = size * thick;
  const fingers = FINGERS.map(([off, palm, long], i): Digit => {
    const turn = h + thumb * off * spread;
    return {
      knuckle: step(wrist, h + thumb * off * 0.9, palm * size),
      h: turn,
      long: long * size,
      beat: i * 0.8,
    };
  });
  const root = step(wrist, h + thumb * 44, size * 0.14);
  const opposed: Digit = {
    knuckle: root,
    h: h + thumb * 58,
    long: size * 0.46,
    beat: 3.6,
  };
  return [
    ...hangOn(arm, m, "hand", [
      flesh(
        step(wrist, h, -0.05 * size),
        step(wrist, h, 0.4 * size),
        [1, 1.25, 1.75, 1.9, 1.2].map((r) => r * w),
        color,
        0.5,
      ),
    ]),
    ...(look.web
      ? fingers
          .slice(1)
          .map((f, i) => webbing(arm, m, fingers[i], f, look.web as PaletteKey))
      : []),
    ...fingers.flatMap((f) => digit(arm, m, f, w, thumb * 7, look)),
    ...digit(arm, m, opposed, w * 1.15, thumb * -18, look),
  ];
};

/** Three claws that spread from the end of a limb, or from `at`, the middle one
 * longest. */
export const talons = (
  arm: Arm,
  m: Moves,
  { size, heading, thick = 0.17 }: Pick<HandLook, "size" | "heading" | "thick">,
  color: PaletteKey,
  at: Spot = arm[2],
): PartDef[] => {
  const [, elbow, wrist] = arm;
  const h = heading ?? headingOf(elbow, wrist);
  return [-34, 0, 34].flatMap((off, i) => {
    const long = size * (off ? 0.8 : 1);
    const middle = step(at, h + off, long * 0.5, 0.02);
    const tip = step(middle, h + off * 0.35, long * 0.5);
    const rig = rigOf(arm, m, "hand", {
      knuckle: [at[0], at[1]],
      heading: (h + off) * RAD,
      length: long,
      beat: i * 0.9,
    });
    return [
      stick(at, middle, size * thick, 0.8, color),
      stick(middle, tip, size * thick * 0.86, 0.06, color),
    ].map((p) => ({ ...p, rig }));
  });
};
