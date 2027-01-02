// How a limb with bones is bent this frame. A chain of fifteen joints suits a
// tentacle, but it bends an arm like a hose. So here the wrist goes to a place,
// the elbow goes where two bones of a fixed length let it, and the hand trails.
//
// The wrist hangs on a spring at that place. The water, a hit and what stands
// near move it there, as they do in limbs.ts.

import type { JointDef } from "~/hull/catalog";
import type { LimbRest } from "~/hull/limbs";
import type { Chain, Water } from "./limbs";

type Joint = NonNullable<LimbRest["joint"]>;
type Spot = readonly [number, number];

/** Own pull back to the place, 1/s², and how soon it stops there. */
const SPRING = 70;
/** Share of the arm that the fastest water moves the wrist by, about. */
const GIVE = 0.3;
const KICK = 0.9;
const FLINCH = 2.2;
/** The furthest that anything throws the wrist, as a share of the arm. */
const THROW = 0.3;
/** Radians that the hand trails the wrist. */
const TRAIL = 0.22;
/** A straight arm has no side to bend to, so it always keeps a little. */
const STRAIGHT = 0.995;

const clamp = (x: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, x));
const length = ([ax, ay]: Spot, [bx, by]: Spot): number =>
  Math.hypot(bx - ax, by - ay);
/** Heading from one spot to another: radians clockwise from the nose. */
const toward = ([ax, ay]: Spot, [bx, by]: Spot): number =>
  Math.atan2(bx - ax, by - ay);
const nearTurn = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Where the elbow is, and the wrist once the bones have reached for `to`. The
 * elbow stays on the side that it bends to at rest. */
export const bendArm = (
  root: Spot,
  { elbow, wrist }: Pick<JointDef, "elbow" | "wrist">,
  to: Spot,
): { elbow: Spot; wrist: Spot } => {
  const [a, b] = [length(root, elbow), length(elbow, wrist)];
  const far = clamp(
    length(root, to),
    Math.abs(a - b) + 0.05 * Math.min(a, b),
    (a + b) * STRAIGHT,
  );
  const line = toward(root, to);
  const inner = Math.acos(
    clamp((a * a + far * far - b * b) / (2 * a * far), -1, 1),
  );
  const out = nearTurn(toward(root, elbow) - toward(root, wrist)) < 0 ? -1 : 1;
  const up = line + out * inner;
  return {
    elbow: [root[0] + Math.sin(up) * a, root[1] + Math.cos(up) * a],
    wrist: [root[0] + Math.sin(line) * far, root[1] + Math.cos(line) * far],
  };
};

/** Where the wrist would go by itself. It walks a slow loop that never closes,
 * and a clench draws it in to the shoulder. */
const placeOf = (
  l: LimbRest,
  j: Joint,
  clench: number,
  clock: number,
): Spot => {
  const beat = clock + l.phase;
  const slow = clock * 0.43 + l.phase * 2.1;
  const drawn = j.holds ? 0 : 0.35 * Math.abs(l.grip) * clench;
  return [
    j.wrist[0] +
      j.path[0] * (0.75 * Math.sin(beat) + 0.25 * Math.sin(slow)) +
      (l.root[0] - j.wrist[0]) * drawn,
    j.wrist[1] +
      j.path[1] * (0.75 * Math.cos(beat) + 0.25 * Math.cos(slow)) +
      (l.root[1] - j.wrist[1]) * drawn,
  ];
};

/** What pushes the wrist off its place, across the body and along it. */
const pushOn = (l: LimbRest, w: Water, [x, y]: Spot): Spot => {
  const k = SPRING * GIVE * l.length;
  let fx = k * (w.flow[0] - w.spin * y);
  let fy = k * (w.flow[1] + w.spin * x);
  for (const p of w.pulls) {
    const [dx, dy] = [p.x - x, p.y - y];
    const d = Math.hypot(dx, dy) + 1e-6;
    const pull = (k * p.force * Math.max(0, 1 - d / p.reach)) / d;
    fx += dx * pull;
    fy += dy * pull;
  }
  return [fx, fy];
};

/** Move the wrist's own spring on: `bend` 0 and 1 are how far it is off its
 * place, and `rate` is how fast it goes. */
const sway = (
  l: LimbRest,
  { bend, rate }: Chain,
  w: Water,
  at: Spot,
  steps: { count: number; size: number; damping: number },
): void => {
  const push = pushOn(l, w, at);
  const most = THROW * l.length;
  const hit = w.flinch * FLINCH * l.length * Math.sign(Math.sin(l.phase * 7));
  for (const i of [0, 1] as const) {
    rate[i] += KICK * l.length * w.surge[i] + (i ? 0 : hit);
    for (let n = 0; n < steps.count; n++) {
      const rub = 2 * steps.damping * Math.sqrt(SPRING) * rate[i];
      rate[i] += steps.size * (push[i] - SPRING * bend[i] - rub);
      bend[i] = clamp(bend[i] + steps.size * rate[i], -most, most);
    }
  }
};

/** The turn and the shift that take a bone from its rest to where it is. */
const moved = (from: Spot, to: Spot, turn: number): number[] => {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return [
    c,
    s,
    to[0] - c * from[0] - s * from[1],
    to[1] + s * from[0] - c * from[1],
  ];
};

export interface ArmInput {
  readonly water: Water;
  readonly clench: number;
  readonly clock: number;
  /** Steps of the spring that are due. */
  readonly steps: { count: number; size: number; damping: number };
}

/** One limb's row, as `onBone` in ship.wgsl reads it. */
export const armRow = (
  l: LimbRest,
  j: Joint,
  c: Chain,
  i: ArmInput,
): number[] => {
  const place = placeOf(l, j, i.clench, i.clock);
  if (!j.holds) sway(l, c, i.water, place, i.steps);
  const to: Spot = [place[0] + c.bend[0], place[1] + c.bend[1]];
  const { elbow, wrist } = bendArm(l.root, j, to);
  const upper = toward(l.root, elbow) - toward(l.root, j.elbow);
  const fore = toward(elbow, wrist) - toward(j.elbow, j.wrist);
  const trail = TRAIL * Math.sin(i.clock + l.phase - 1.1) * Math.sign(l.swing);
  const [bent, drum] = j.grasp ?? [0, 0];
  return [
    ...moved(l.root, l.root, upper),
    ...moved(j.elbow, elbow, fore),
    // A hand that holds something keeps its heading.
    ...moved(j.wrist, wrist, j.holds ? 0 : fore + trail),
    clamp(bent + (j.holds ? 0 : 1.6 * Math.abs(l.grip) * i.clench), 0.02, 1.9),
    drum,
    0,
    0,
  ];
};
