// One layer of feathers of a bird's wing. A wing is three of them in one place:
// long flight feathers, the coverts over their roots, and the small ones over
// those (`angelWing` in horrors.ts).

import type { PrimDef, V3 } from "./catalog";

type PlumageDef = Extract<PrimDef, { kind: "plumage" }>;

/** Where a feather is cut along its length, closer together at the round tip. */
const RINGS = [0, 0.14, 0.34, 0.56, 0.74, 0.87, 0.95, 1];
/** And across: a vane, the shaft, a vane. */
const VANE = [-1, -0.5, 0, 0.5, 1];
/** One edge of a feather lies over the next, as shingles do. */
const TILT = 0.55;
const ARCH = 0.8;
/** How far a tip sinks, as a share of the feather's length. */
const DROOP = 0.16;

/** Feather `i`: where it is rooted, the way it points and how long it is. */
const quill = ({ span, quills, long, torn }: PlumageDef, i: number) => {
  const v = quills > 1 ? i / (quills - 1) : 1;
  const rag = (((i + quills) * 0.618) % 1) ** 2;
  return {
    // Out from the shoulder, forward to the wrist, and back to the hand.
    root: [
      -0.25 * span * Math.sin(Math.PI * v ** 0.8),
      0.56 * span * v,
    ] as const,
    // They fan from straight back at the shoulder to straight out at the hand.
    heading: 0.1 + 1.85 * (1 - v) ** 1.1,
    length:
      span *
      long *
      (0.42 + 0.58 * Math.sin(Math.PI * (0.05 + 0.62 * v))) *
      (1 - 0.45 * rag * torn),
  };
};

/** Half the width at `s`: a thin quill, a long even vane and a round tip. */
const vaneAt = (s: number): number =>
  Math.min(1, 0.3 + s * 3.2) *
  Math.sqrt(Math.max(0, 1 - Math.max(0, (s - 0.72) / 0.28) ** 2));

const norm = ([x, y, z]: V3): V3 => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};

/** Every point of feather `i`, ring by ring, with the way it faces. */
const feather = (d: PlumageDef, i: number): { at: V3; faces: V3 }[] => {
  const { root, heading, length } = quill(d, i);
  let [x, y] = root;
  return RINGS.flatMap((s, r) => {
    // It bows back on its way out.
    const a = heading + 0.32 * s * s;
    const [dx, dy] = [Math.sin(a), Math.cos(a)];
    const step = (s - (RINGS[r - 1] ?? 0)) * length;
    x += dx * step;
    y += dy * step;
    const w = ((0.72 * d.span) / d.quills) * vaneAt(s);
    const fall = 2 * DROOP * s;
    return VANE.map((u) => {
      const slope = 0.5 * TILT - ARCH * u;
      const up = 0.5 * w * (TILT * u + ARCH * (1 - u * u));
      return {
        at: [x + dy * u * w, y - dx * u * w, up - DROOP * length * s * s],
        faces: norm([fall * dx - slope * dy, fall * dy + slope * dx, 1]),
      };
    });
  });
};

export const plumage = (d: PlumageDef) => {
  const points = Array.from({ length: d.quills }, (_, i) =>
    feather(d, i),
  ).flat();
  const across = VANE.length;
  const each = RINGS.length * across;
  return {
    verts: points.map((p) => p.at),
    normals: points.map((p) => p.faces),
    faces: points.flatMap((_, c): V3[] =>
      c % each >= across && c % across > 0
        ? [
            [c, c - 1, c - across],
            [c - 1, c - across - 1, c - across],
          ]
        : [],
    ),
    // One shoulder drives every layer, so they all bend by the same rule.
    reach: points.map(({ at: [x, y] }) =>
      Math.min(1, Math.hypot(x, y) / d.span),
    ),
    // Each feather has its own dark root and pale end: that is what shows layers.
    fade: points.map(
      (_, c) => 0.3 + 0.7 * RINGS[Math.floor((c % each) / across)],
    ),
  };
};
