// What a picture of a hull says without opinion. `design.ts` puts these numbers
// next to the same numbers of the hull's peers, so no threshold is guessed.

/** A square RGBA picture with nothing behind the hull. */
export interface Still {
  readonly rgba: Uint8Array;
  readonly side: number;
}

/** 1 where the hull is. */
export type Mask = Uint8Array;

const light = ({ rgba }: Still, i: number): number =>
  (0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2]) /
  255;

export const maskOf = ({ rgba }: Still): Mask =>
  Uint8Array.from({ length: rgba.length / 4 }, (_, i) =>
    rgba[i * 4 + 3] > 127 ? 1 : 0,
  );

const total = (mask: Mask): number => mask.reduce((n, on) => n + on, 0);

/** 1 for the same outline, 0 for two that never meet. */
export const likeness = (a: Mask, b: Mask): number => {
  let both = 0;
  let either = 0;
  for (let i = 0; i < a.length; i++) {
    both += a[i] & b[i];
    either += a[i] | b[i];
  }
  return either ? both / either : 1;
};

type P2 = readonly [number, number];
const turn = (o: P2, a: P2, b: P2): number =>
  (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** One side of the convex hull of points in order. */
const chain = (points: readonly P2[]): P2[] => {
  const out: P2[] = [];
  for (const p of points) {
    while (
      out.length > 1 &&
      turn(out[out.length - 2], out[out.length - 1], p) <= 0
    )
      out.pop();
    out.push(p);
  }
  return out;
};

/** Share of the tightest band round the body that the body fills. A block is
 * near 1; arms, wings and horns with air between them bring it down. */
export const solidity = (mask: Mask, side: number): number => {
  const ends = Array.from({ length: side }, (_, y): P2[] => {
    const row = mask.subarray(y * side, (y + 1) * side);
    const from = row.indexOf(1);
    return from < 0
      ? []
      : [
          [y, from],
          [y, row.lastIndexOf(1) + 1],
        ];
  }).flat();
  const ring = [...chain(ends).slice(0, -1), ...chain(ends.toReversed())];
  const twice = ring.reduce((sum, p, i) => {
    const q = ring[(i + 1) % ring.length];
    return sum + p[0] * q[1] - q[0] * p[1];
  }, 0);
  return twice ? Math.min(1, total(mask) / (Math.abs(twice) / 2)) : 0;
};

/** Share of the outline that stands out from a dark place. */
export const litEdge = (still: Still, mask: Mask, dark = 0.1): number => {
  const { side } = still;
  let edge = 0;
  let lit = 0;
  for (let i = side; i < mask.length - side; i++) {
    const inside = mask[i - 1] & mask[i + 1] & mask[i - side] & mask[i + side];
    if (!mask[i] || inside) continue;
    edge++;
    if (light(still, i) > dark) lit++;
  }
  return edge ? lit / edge : 0;
};

const GRID = 24;

/** The colour of each cell of a coarse grid, on black: what is left when you
 * squint. */
const squint = ({ rgba, side }: Still): Float32Array => {
  const cells = new Float32Array(GRID * GRID * 3);
  const cell = side / GRID;
  const share = 1 / (255 * 255 * cell ** 2);
  for (let i = 0; i < side ** 2; i++) {
    const at =
      Math.floor(Math.floor(i / side) / cell) * GRID +
      Math.floor((i % side) / cell);
    for (let c = 0; c < 3; c++)
      cells[at * 3 + c] += rgba[i * 4 + c] * rgba[i * 4 + 3] * share;
  }
  return cells;
};

export interface Focus {
  /** Share of the side, from the middle: -0.5 to 0.5, y down. */
  readonly x: number;
  readonly y: number;
  /** How much more it stands out than the next place that is not beside it. 1
   * is a tie: the look has nowhere to rest. */
  readonly lead: number;
}

/** Where the look goes first: the place whose colour is furthest from the rest
 * of the body. */
export const focusOf = (still: Still): Focus => {
  const cells = squint(still);
  const cell = (i: number) => cells.subarray(i * 3, i * 3 + 3);
  const all = Array.from({ length: GRID * GRID }, (_, i) => i);
  const body = all.filter((i) => Math.max(...cell(i)) > 0.02);
  const mean = [0, 1, 2].map(
    (c) => body.reduce((sum, i) => sum + cell(i)[c], 0) / body.length,
  );
  const odd = all.map((i) =>
    body.includes(i) ? Math.hypot(...mean.map((m, c) => cell(i)[c] - m)) : 0,
  );
  const top = odd.indexOf(Math.max(...odd));
  const far = (i: number) =>
    Math.hypot(
      (i % GRID) - (top % GRID),
      Math.floor(i / GRID) - Math.floor(top / GRID),
    );
  return {
    x: ((top % GRID) + 0.5) / GRID - 0.5,
    y: (Math.floor(top / GRID) + 0.5) / GRID - 0.5,
    lead: odd[top] / Math.max(1e-6, ...odd.filter((_, i) => far(i) > 4)),
  };
};

export const HUES = [
  "black",
  "pale",
  "red",
  "gold",
  "green",
  "blue",
  "violet",
] as const;
export type Hue = (typeof HUES)[number];

const hueOf = (r: number, g: number, b: number): Hue => {
  const top = Math.max(r, g, b);
  const span = top - Math.min(r, g, b);
  if (top < 46) return "black";
  if (span < top * 0.28) return "pale";
  const sector =
    top === r
      ? (g - b) / span
      : top === g
        ? 2 + (b - r) / span
        : 4 + (r - g) / span;
  const angle = (sector * 60 + 360) % 360;
  if (angle < 18 || angle >= 330) return "red";
  if (angle < 70) return "gold";
  if (angle < 170) return "green";
  return angle < 245 ? "blue" : "violet";
};

/** Share of the body in each colour. */
export const huesOf = ({ rgba }: Still, mask: Mask): Record<Hue, number> => {
  const out = Object.fromEntries(HUES.map((h) => [h, 0])) as Record<
    Hue,
    number
  >;
  const share = 1 / Math.max(1, total(mask));
  mask.forEach((on, i) => {
    if (on) out[hueOf(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2])] += share;
  });
  return out;
};
