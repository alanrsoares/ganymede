// What a move, rotate or scale gesture does to a part. Pure: the running
// operator (modal.ts) feeds it pointer positions and key presses.

import { partRotMat } from "~/hull/bake";
import type { V3 } from "~/hull/catalog";
import { about, type Mat3, matMul, mulV, partAngles, transpose } from "./mat3";

export type TransformOp = "move" | "rotate" | "scale";
export type Axis = 0 | 1 | 2;
export const AXES = [0, 1, 2] as const;
export const AXIS_NAME = ["X", "Y", "Z"] as const;

/** Hold a gesture to one axis, or to the plane that the axis stands on. */
export interface Lock {
  readonly axis: Axis;
  readonly plane: boolean;
}

export interface V2 {
  readonly x: number;
  readonly y: number;
}

export interface Placement {
  pos: V3;
  rot: V3;
  scale: V3;
}

/** How the view maps hull units to pixels, and where the pivot is on screen. */
export interface Lens {
  readonly mat: Mat3;
  readonly radius: number;
  readonly pivot: V2;
}

export interface Gesture {
  readonly op: TransformOp;
  readonly lock: Lock | null;
  readonly start: V2;
  readonly now: V2;
  /** Digits typed so far. They beat the pointer. */
  readonly typed: string;
  readonly snap: boolean;
  /** Snap in finer steps. */
  readonly fine: boolean;
}

export type Change =
  | { readonly op: "move"; readonly by: V3 }
  | { readonly op: "rotate"; readonly mat: Mat3; readonly angle: number }
  | { readonly op: "scale"; readonly by: V3 };

export const POS_LIMIT = 1.6;
export const SCALE_LIMITS = [0.02, 2.5] as const;

const RAD = Math.PI / 180;
const UNIT: Record<Axis, V3> = { 0: [1, 0, 0], 1: [0, 1, 0], 2: [0, 0, 1] };
/** An axis that points almost at the viewer gives the pointer no direction. */
const EDGE_ON = 0.12;

const clamp = (n: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, n));
const tidy = (n: number): number => Math.round(n * 1e4) / 1e4 || 0;
const snapTo = (n: number, step: number): number => Math.round(n / step) * step;
const map3 = (v: V3, f: (n: number, i: Axis) => number): V3 => [
  f(v[0], 0),
  f(v[1], 1),
  f(v[2], 2),
];
const isLocked = (lock: Lock | null, axis: Axis): boolean =>
  lock !== null && (lock.axis === axis) === lock.plane;

/** Add a key press to a typed number. Null when the key is not part of one. */
export const typeKey = (typed: string, key: string): string | null => {
  if (/^\d$/.test(key)) return typed + key;
  if (key === ".") return typed.includes(".") ? typed : `${typed}.`;
  if (key === "-") return typed.startsWith("-") ? typed.slice(1) : `-${typed}`;
  if (key === "Backspace" && typed) return typed.slice(0, -1);
  return null;
};

const typedNumber = (typed: string): number | null => {
  const n = Number.parseFloat(typed);
  return Number.isNaN(n) ? null : n;
};

// --- move -------------------------------------------------------------------

const alongAxis = (axis: Axis, delta: V2, { mat, radius }: Lens): number => {
  const [x, y] = mulV(mat, UNIT[axis]);
  const size = x * x + y * y;
  return size < EDGE_ON ** 2
    ? -delta.y / radius
    : (delta.x * x + delta.y * y) / (size * radius);
};

const acrossPlane = (normal: Axis, delta: V2, lens: Lens): V3 => {
  const [a, b] = AXES.filter((x) => x !== normal);
  const u = mulV(lens.mat, UNIT[a]);
  const w = mulV(lens.mat, UNIT[b]);
  const det = u[0] * w[1] - u[1] * w[0];
  const out: V3 = [0, 0, 0];
  if (Math.abs(det) < 0.02) return out;
  const [x, y] = [delta.x / lens.radius, delta.y / lens.radius];
  out[a] = (x * w[1] - y * w[0]) / det;
  out[b] = (u[0] * y - u[1] * x) / det;
  return out;
};

const readMove = (g: Gesture, lens: Lens): V3 => {
  const typed = typedNumber(g.typed);
  // As in Blender, a number with no axis goes along X.
  if (typed !== null) {
    const axis = g.lock && !g.lock.plane ? g.lock.axis : 0;
    return map3(UNIT[axis], (n) => n * typed);
  }
  const delta = { x: g.now.x - g.start.x, y: g.now.y - g.start.y };
  if (!g.lock)
    return mulV(transpose(lens.mat), [
      delta.x / lens.radius,
      delta.y / lens.radius,
      0,
    ]);
  if (g.lock.plane) return acrossPlane(g.lock.axis, delta, lens);
  const along = alongAxis(g.lock.axis, delta, lens);
  return map3(UNIT[g.lock.axis], (n) => n * along);
};

// --- rotate -----------------------------------------------------------------

const bearing = (p: V2, pivot: V2): number =>
  Math.atan2(p.y - pivot.y, p.x - pivot.x);

const readTurn = (g: Gesture, lens: Lens): number => {
  const typed = typedNumber(g.typed);
  if (typed !== null) return typed * RAD;
  const swept = bearing(g.now, lens.pivot) - bearing(g.start, lens.pivot);
  // The short way round, so a sweep over the seam does not jump a full turn.
  const turn = Math.atan2(Math.sin(swept), Math.cos(swept));
  const facing = g.lock ? mulV(lens.mat, UNIT[g.lock.axis])[2] : 1;
  return facing < 0 ? -turn : turn;
};

const turnAxis = (g: Gesture, lens: Lens): V3 =>
  g.lock ? UNIT[g.lock.axis] : mulV(transpose(lens.mat), [0, 0, 1]);

// --- scale ------------------------------------------------------------------

const readScale = (g: Gesture, { pivot }: Lens): number => {
  const reach = (p: V2) => Math.hypot(p.x - pivot.x, p.y - pivot.y);
  return typedNumber(g.typed) ?? reach(g.now) / Math.max(reach(g.start), 12);
};

export const readGesture = (g: Gesture, lens: Lens): Change => {
  const step = (n: number, coarse: number, fine: number): number =>
    g.snap && !g.typed ? snapTo(n, g.fine ? fine : coarse) : n;
  switch (g.op) {
    case "move":
      return {
        op: "move",
        by: map3(readMove(g, lens), (n) => step(n, 0.05, 0.01)),
      };
    case "rotate": {
      const angle = step(readTurn(g, lens) / RAD, 15, 5);
      return {
        op: "rotate",
        angle,
        mat: about(turnAxis(g, lens), angle * RAD),
      };
    }
    case "scale": {
      const factor = step(readScale(g, lens), 0.1, 0.05);
      return {
        op: "scale",
        by: map3([1, 1, 1], (_, axis) => (isLocked(g.lock, axis) ? 1 : factor)),
      };
    }
  }
};

/** `from` after the change. Several parts turn and grow about one `pivot`. */
export const place = (
  from: Placement,
  pivot: V3,
  change: Change,
): Placement => {
  const inReach = (v: V3): V3 =>
    map3(v, (n) => tidy(clamp(n, -POS_LIMIT, POS_LIMIT)));
  if (change.op === "move")
    return {
      ...from,
      pos: inReach(map3(from.pos, (n, i) => n + change.by[i])),
    };
  const arm = map3(from.pos, (n, i) => n - pivot[i]);
  if (change.op === "rotate") {
    const swung = mulV(change.mat, arm);
    return {
      scale: from.scale,
      pos: inReach(map3(pivot, (n, i) => n + swung[i])),
      rot: map3(partAngles(matMul(change.mat, partRotMat(from.rot))), tidy),
    };
  }
  return {
    rot: from.rot,
    pos: inReach(map3(pivot, (n, i) => n + arm[i] * change.by[i])),
    scale: map3(from.scale, (n, i) =>
      tidy(clamp(Math.abs(n * change.by[i]), ...SCALE_LIMITS)),
    ),
  };
};

/** A tiny negative number reads 0, not -0. */
const fixed = (n: number, digits: number): string =>
  (Number(n.toFixed(digits)) + 0).toFixed(digits);

const lockText = (lock: Lock | null, frame: string): string => {
  if (!lock) return "";
  const names = lock.plane
    ? AXES.filter((a) => a !== lock.axis).map((a) => AXIS_NAME[a])
    : [AXIS_NAME[lock.axis]];
  return ` along ${frame} ${names.join("")}`;
};

/** The live numbers, for the viewport header. */
export const describe = (
  { lock, typed }: Pick<Gesture, "lock" | "typed">,
  change: Change,
): string => {
  const entry = typed ? `  [${typed}]` : "";
  if (change.op === "rotate")
    return `Rotate ${fixed(change.angle, 1)}°${lockText(lock, "hull")}${entry}`;
  const [word, frame] =
    change.op === "move" ? ["Move", "hull"] : ["Scale", "part"];
  const values = AXES.filter((a) => !isLocked(lock, a))
    .map((a) => `${AXIS_NAME[a]} ${fixed(change.by[a], 3)}`)
    .join("  ");
  return `${word} ${values}${lockText(lock, frame)}${entry}`;
};
