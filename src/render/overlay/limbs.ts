// How every limb of a horror is bent this frame. Three things bend one:
//
//   muscle  what the creature does with it: it idles, coils, reaches (`poseOf`)
//   water   what its own motion does to it. Each limb is a chain of joints on
//           springs. The body drags the chain through the water, so it streams
//           behind, swings past when the body stops, and cracks like a whip
//           when a coil lets go (`swim`).
//   pulls   what stands near: a well draws it in, a hull shoves it (pulls.ts).
//
// ship.wgsl `vsRigged` bends the mesh to the angles written here. This only
// reads the world: the state it keeps is for the picture, by ship id.

import { clamp01 } from "~/engine/physics";
import type { HullTier } from "~/hull/catalog";
import type { HullId } from "~/hull/ids";
import { hullLimbs, type LimbRest } from "~/hull/limbs";
import type { LightCycle } from "~/world";
import { armRow } from "./arms";
import type { HorrorPose } from "./horror-pose";
import type { Pull } from "./pulls";

/** Joints of a limb, evenly spaced from just past its root to its tip. */
export const JOINTS = 15; // mirror: ship.wgsl
/** One limb's row: how far it is stretched, then the angle of each joint. A limb
 * with bones fills it in its own way (arms.ts). */
export const LIMB_FLOATS = JOINTS + 1;
export const MAX_LIMBS = 1024;

const STEP = 1 / 120; // s
/** The page was away for longer than this: carry on from here. */
const MAX_STEPS = 12;
/** A body that was not here before arrives with its limbs already at rest. */
const SETTLE_STEPS = 90;

/** Pull between neighbours, 1/s². It sets how fast a crack runs to the tip:
 * JOINTS / sqrt(TENSION) seconds, a little over half of one. */
const TENSION = 700;
const VISCOUS = 5;
/** Below 1 a limb overshoots, and that is what makes it look heavy. */
const DAMPING = 0.3;
/** Push of the water, and how much a change of speed throws a limb. */
const DRAG = 260;
const KICK = 14;
/** Tip speed after a hit that takes a good share of the hit points, rad/s. */
const FLINCH = 9;
/** The furthest that one joint gives, on top of its pose. */
const JOINT_STOP = 0.4;

const along = Array.from({ length: JOINTS }, (_, j) => (j + 1) / JOINTS);
/** Own pull back to the pose, 1/s²: firm at the root, limp at the tip. */
const SPRING = along.map((s) => (9 - 6 * s) ** 2);

const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const fract = (x: number): number => x - Math.floor(x);

interface Stroke {
  readonly coil: number;
  readonly reach: number;
  readonly bend: number;
}

/** How far an arm is coiled, how hard it reaches, and where on it the bend is.
 * An octopus reaches by curling the arm up from its tip, then sending one bend
 * from root to tip: behind the bend the arm is straight, ahead of it the arm is
 * still coiled. */
const strokeAt = (own: number, clock: number): Stroke => {
  const u = fract(clock * 0.045 + own * 0.618);
  return {
    coil: smooth(0, 0.3, u) * (1 - smooth(0.42, 0.8, u)),
    reach: smooth(0.3, 0.42, u) * (1 - smooth(0.8, 0.98, u)),
    bend: smooth(0.34, 0.82, u) * 1.15,
  };
};

/** What an arm does by itself at `s`, toward its own curl. */
const reaching = (l: LimbRest, k: Stroke, s: number): number => {
  const ahead = Math.max(s - k.bend, 0);
  const fold = Math.sin(Math.PI * clamp01(k.bend));
  return (
    2.8 * k.coil * ahead * ahead +
    1.2 * k.reach * fold * smooth(k.bend - 0.14, k.bend + 0.14, s) -
    Math.abs(l.curl) * Math.min(s, k.bend) ** 1.35 * 0.7 * k.reach
  );
};

/** A tentacle never hangs straight: it leaves the body one way, bends back, and
 * rolls up its tip, each by its own amount. */
const lounging = (l: LimbRest, k: Stroke, s: number): number => {
  const roll = 1.2 + 1.7 * fract(l.phase * 0.37);
  const tip = Math.max(0, s - 0.5) * 2;
  return (
    (1 - 0.7 * k.reach) * roll * tip * tip -
    0.7 * Math.sin(Math.PI * Math.min(1, s * 1.3))
  );
};

type Pose = (l: LimbRest, k: Stroke, clock: number, s: number) => number;

const armPose: Pose = (l, k, clock, s) => {
  const own = l.phase;
  const wave =
    0.17 * Math.sin(clock + own - 4.4 * s) +
    0.08 * Math.sin(clock * 0.43 + own * 2.1 - 2.6 * s);
  const inward = l.curl < 0 ? -1 : 1;
  return (
    Math.min(Math.abs(l.swing) / 0.42, 1.2) *
    (inward * reaching(l, k, s) + s * wave * (1 - 0.6 * k.reach))
  );
};

const tentaclePose: Pose = (l, k, clock, s) => {
  const own = l.phase;
  // Two waves run out to the tip and never meet the same way twice.
  const wave =
    0.46 * Math.sin(clock * 0.9 + own - 7 * s) +
    0.24 * Math.sin(clock * 0.43 + own * 2.1 - 3.6 * s);
  const inward = l.curl < 0 ? -1 : 1;
  return (
    Math.min(Math.abs(l.swing) / 0.36, 1.2) *
      (inward * reaching(l, k, s) + s ** 0.8 * wave * (1 - 0.5 * k.reach)) +
    inward * lounging(l, k, s)
  );
};

/** A wing or a fin turns about its root. */
const bladePose: Pose = (l, _, clock, s) =>
  0 -
  s *
    l.swing *
    (Math.sin(clock + l.phase - l.lag * s) +
      0.4 * Math.sin(clock * 0.43 + l.phase * 2.1 - l.lag * 0.6 * s));

const poseOf = (l: LimbRest): Pose =>
  l.tentacle ? tentaclePose : l.boneless ? armPose : bladePose;

/** Muscle keeps its volume: an arm that reaches gets longer, one that coils
 * gets shorter, and the shader makes it thinner or thicker to match. */
const stretchOf = (l: LimbRest, k: Stroke, clench: number): number => {
  if (!l.boneless) return 1;
  const power = Math.min(Math.abs(l.swing) / 0.42, 1.2);
  const squeeze = Math.max(-1, Math.min(1, clench));
  return 1 + power * (0.16 * k.reach - 0.07 * k.coil) - 0.08 * squeeze;
};

/** What the water does to a limb. */
export interface Water {
  /** It runs this way past the body, ship-local. */
  readonly flow: readonly [number, number];
  /** Change of `flow` since the last frame. */
  readonly surge: readonly [number, number];
  /** The body's turn, radians a second. */
  readonly spin: number;
  /** The clench as each joint feels it. */
  readonly coil: Float32Array;
  readonly flinch: number;
  readonly pulls: readonly Pull[];
}

/** A chain of joints: how far each is off its pose, and how fast it turns. */
export interface Chain {
  readonly bend: Float32Array;
  readonly rate: Float32Array;
}

const chain = (): Chain => ({
  bend: new Float32Array(JOINTS),
  rate: new Float32Array(JOINTS),
});

const force = new Float32Array(JOINTS);

/** The order to coil or let go runs down a limb, a joint in this many seconds.
 * That is what cracks it like a whip, instead of opening it like a fan. */
const NERVE = 0.01;

/** What each joint felt last, moved on toward the tip by `dt` seconds. */
const nerve = (last: Float32Array, clench: number, dt: number) => {
  const felt = (j: number): number => (j < 0 ? clench : last[j]);
  return last.map((_, j) => {
    const from = Math.max(-1, j - dt / NERVE);
    const k = Math.floor(from);
    return felt(k) + (from - k) * (felt(Math.min(j, k + 1)) - felt(k));
  });
};

/** How far joint `j` wants to coil, radians for each radian of grip. */
const coiled = (coil: Float32Array, j: number): number =>
  j < 0 ? 0 : coil[j] * along[j] ** 2;

/** What it takes to hold joint `j` there against its neighbours. */
const hold = (coil: Float32Array, j: number): number => {
  const here = coiled(coil, j);
  const next = j < JOINTS - 1 ? coiled(coil, j + 1) : here;
  return SPRING[j] * here - TENSION * (coiled(coil, j - 1) + next - 2 * here);
};

/** Bones hold a wing open: it gives this much of what a boneless arm does. */
const BONES = 0.05;

/** Share of the water's push that a limb gives way to. A claw is stiff, and a
 * part that only turns in place feels no water. */
const giveOf = (l: LimbRest): number =>
  l.lag > 0
    ? Math.min(1, Math.abs(l.swing) / 0.3) ** 1.5 * (l.boneless ? 1 : BONES)
    : 0;

/** Where each joint is, and the way it points: x, y, dx, dy. */
const lie = new Float32Array(JOINTS * 4);

/** Turn each joint toward the mean pull on the part of the limb beyond it, so a
 * hull that meets the tip bends the arm above it too. */
const pullAt = (pulls: readonly Pull[], give: number): void => {
  let fx = 0;
  let fy = 0;
  for (let j = JOINTS - 1; j >= 0; j--) {
    const o = j * 4;
    for (const p of pulls) {
      const x = p.x - lie[o];
      const y = p.y - lie[o + 1];
      const d = Math.sqrt(x * x + y * y) + 1e-6;
      const k = (p.force * Math.max(0, 1 - d / p.reach)) / d;
      fx += x * k;
      fy += y * k;
    }
    const turn = (fx * lie[o + 3] - fy * lie[o + 2]) / (JOINTS - j);
    force[j] += give * DRAG * (0.35 + 0.65 * along[j]) * turn;
  }
};

/** Load each joint for the way the limb lies now. A stretch that points down
 * the stream feels nothing, so a limb never overshoots it for long. */
const load = (l: LimbRest, c: Chain, pose: Float32Array, w: Water): void => {
  const give = giveOf(l);
  const hit = w.flinch * FLINCH * Math.sign(Math.sin(l.phase * 7));
  let [x, y] = l.root;
  for (let j = 0; j < JOINTS; j++) {
    const s = along[j];
    const a = l.heading + l.curl * s ** 1.35 + pose[j] + c.bend[j];
    const [dx, dy] = [Math.sin(a), Math.cos(a)];
    x += (dx * l.length) / JOINTS;
    y += (dy * l.length) / JOINTS;
    const wx = w.flow[0] - w.spin * y;
    const wy = w.flow[1] + w.spin * x;
    const push = DRAG * (0.35 + 0.65 * s) * (wx * dy - wy * dx);
    const jerk = KICK * (w.surge[0] * dy - w.surge[1] * dx) + hit;
    force[j] = give * push - l.grip * hold(w.coil, j);
    c.rate[j] += give * s * jerk;
    lie.set([x, y, dx, dy], j * 4);
  }
  if (w.pulls.length > 0) pullAt(w.pulls, give);
};

/** One step of speed for every joint, off the pull of its neighbours. */
const pullOn = ({ bend, rate }: Chain, damping: number): void => {
  const tip = JOINTS - 1;
  for (let j = 0; j < JOINTS; j++) {
    const [a, v] = [bend[j], rate[j]];
    const pull = (j ? bend[j - 1] : 0) + (j < tip ? bend[j + 1] : a) - 2 * a;
    const rub = (j ? rate[j - 1] : 0) + (j < tip ? rate[j + 1] : v) - 2 * v;
    const own = SPRING[j] * a + 2 * damping * Math.sqrt(SPRING[j]) * v;
    rate[j] += STEP * (force[j] - own + TENSION * pull + VISCOUS * rub);
  }
};

/** Move a chain on by `steps`. */
const swim = (c: Chain, steps: number, damping: number): void => {
  const { bend, rate } = c;
  for (let n = 0; n < steps; n++) {
    pullOn(c, damping);
    // Only now: a chain that moves joint by joint feeds itself and blows up.
    for (let j = 0, root = 0; j < JOINTS; j++) {
      const to = bend[j] + STEP * rate[j] - root;
      root += Math.max(-JOINT_STOP, Math.min(JOINT_STOP, to));
      bend[j] = root;
    }
  }
};

interface Body {
  /** What it was last bent for. */
  sight: LimbInput;
  readonly hull: HullId;
  tier: HullTier;
  chains: Map<string, Chain>;
  at: number; // ms
  owed: number; // s not yet moved on by
  heading: number;
  hp: number;
  water: Water;
  seen: number;
}

/** One body this frame. */
export interface LimbInput {
  readonly hull: HullId;
  readonly tier: HullTier;
  readonly ship: LightCycle;
  /** Drawn game angle, own spin included. */
  readonly heading: number;
  readonly pose: HorrorPose;
  /** What it feels from outside, ship-local (`pullsOn`). */
  readonly pulls: readonly Pull[];
  /** The clock its idle motion runs on (ShipVisual.wavePhase). */
  readonly clock: number;
  /** Speed of its kind: a great one moves as if through tar. */
  readonly speed: number;
  readonly now: number;
}

const waterOf = (b: Body | undefined, i: LimbInput, dt: number): Water => {
  const flow = [i.pose.dragX, i.pose.dragY] as const;
  const { pulls } = i;
  const { clench } = i.pose;
  if (!b) {
    const coil = new Float32Array(JOINTS).fill(clench);
    return { flow, surge: [0, 0], spin: 0, coil, flinch: 0, pulls };
  }
  const turn = i.heading - b.heading;
  const spin = dt > 0 ? Math.atan2(Math.sin(turn), Math.cos(turn)) / dt : 0;
  const lost = Math.max(0, b.hp - i.ship.hp) / i.ship.maxHp;
  return {
    flow,
    surge: [flow[0] - b.water.flow[0], flow[1] - b.water.flow[1]],
    spin: 0.16 * Math.max(-4, Math.min(4, spin)),
    coil: nerve(b.water.coil, clench, dt),
    flinch: Math.min(1, lost * 4),
    pulls,
  };
};

/** The chains of a form. A limb that the last form had too goes on as it was. */
const chainsFor = (
  limbs: readonly LimbRest[],
  before?: Map<string, Chain>,
): Map<string, Chain> =>
  new Map(limbs.map((l) => [l.key, before?.get(l.key) ?? chain()]));

export interface Limbs {
  /** LIMB_FLOATS for each limb drawn this frame. */
  readonly rows: Float32Array<ArrayBuffer>;
  count: number;
  /** Start a frame, and forget the bodies that the last one did not draw. */
  begin(): void;
  /** Bend the limbs of one body; its first row, or -1 when there is no room. */
  bend(input: LimbInput): number;
}

const samePulls = (a: readonly Pull[], b: readonly Pull[]): boolean =>
  a.length === b.length && a.every((p, n) => p.x === b[n].x && p.y === b[n].y);

const sameSight = (a: LimbInput, b: LimbInput): boolean =>
  a.tier === b.tier &&
  a.heading === b.heading &&
  a.clock === b.clock &&
  a.pose.dragX === b.pose.dragX &&
  a.pose.dragY === b.pose.dragY &&
  a.pose.clench === b.pose.clench &&
  a.pose.veil === b.pose.veil &&
  samePulls(a.pulls, b.pulls);

/** The body as the last frame left it, unless it is another one by now. One
 * that changed while no time went by is another picture, not another moment:
 * the gallery held still. A paused game changes nothing, so it keeps its limbs. */
const met = (bodies: Map<number, Body>, i: LimbInput): Body | undefined => {
  const b = bodies.get(i.ship.id);
  if (!b || b.hull !== i.hull || i.now < b.at) return undefined;
  return i.now > b.at || sameSight(b.sight, i) ? b : undefined;
};

/** The body as it is now, with the steps that its limbs are behind; -1 when it
 * has only just come. */
const caughtUp = (
  last: Body | undefined,
  i: LimbInput,
  seen: number,
): { body: Body; steps: number } => {
  const dt = last ? (i.now - last.at) / 1000 : 0;
  const due = (last?.owed ?? 0) + dt * (0.55 + 0.45 * i.speed);
  const chains =
    last?.tier === i.tier
      ? last.chains
      : chainsFor(hullLimbs(i.hull, i.tier), last?.chains);
  return {
    body: {
      sight: i,
      hull: i.hull,
      tier: i.tier,
      chains,
      at: i.now,
      owed: due % STEP,
      heading: i.heading,
      hp: i.ship.hp,
      water: waterOf(last, i, dt),
      seen,
    },
    steps: last ? Math.min(MAX_STEPS, Math.floor(due / STEP)) : -1,
  };
};

const pose = new Float32Array(JOINTS);

/** Move one limb on, and write its row at `o`. */
const writeLimb = (
  rows: Float32Array,
  o: number,
  l: LimbRest,
  { body, steps }: ReturnType<typeof caughtUp>,
  i: LimbInput,
): void => {
  const c = body.chains.get(l.key) as Chain;
  const settles = steps < 0;
  if (l.joint) {
    const count = settles ? SETTLE_STEPS : steps;
    const damping = settles ? 1 : DAMPING;
    const due = { count, size: STEP, damping };
    const at = { water: body.water, clench: i.pose.clench, clock: i.clock };
    rows.set(armRow(l, l.joint, c, { ...at, steps: due }), o);
    return;
  }
  const k = strokeAt(l.phase, i.clock);
  const bent = poseOf(l);
  for (let j = 0; j < JOINTS; j++) pose[j] = bent(l, k, i.clock, along[j]);
  load(l, c, pose, body.water);
  if (settles) swim(c, SETTLE_STEPS, 1);
  else swim(c, steps, DAMPING);
  rows[o] = stretchOf(l, k, i.pose.clench);
  const veil = l.veil * i.pose.veil;
  for (let j = 0; j < JOINTS; j++) rows[o + 1 + j] = pose[j] + c.bend[j] + veil;
};

export const createLimbs = (): Limbs => {
  const rows = new Float32Array(MAX_LIMBS * LIMB_FLOATS);
  const bodies = new Map<number, Body>();
  let frame = 0;
  const out: Limbs = {
    rows,
    count: 0,
    begin() {
      for (const [id, b] of bodies) if (b.seen < frame) bodies.delete(id);
      frame++;
      out.count = 0;
    },
    bend(i) {
      const limbs = hullLimbs(i.hull, i.tier);
      const first = out.count;
      if (first + limbs.length > MAX_LIMBS) return -1;
      const now = caughtUp(met(bodies, i), i, frame);
      bodies.set(i.ship.id, now.body);
      limbs.forEach((l, n) => {
        writeLimb(rows, (first + n) * LIMB_FLOATS, l, now, i);
      });
      out.count += limbs.length;
      return first;
    },
  };
  return out;
};
