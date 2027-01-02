// The limbs of a body, in one fixed order. The bake writes a limb's place in
// this list on each of its vertices (hull/bake.ts), and the overlay works out
// how that limb is bent (render/overlay/limbs.ts), so the two always agree.

import {
  type HullTier,
  type JointDef,
  type PartDef,
  type RigDef,
  TIER_LEVELS,
} from "./catalog";
import { formParts, type HullId } from "./ids";

/** One limb at rest. Angles are radians clockwise from the nose (+Y). */
export interface LimbRest {
  readonly key: string;
  readonly root: readonly [number, number];
  readonly heading: number;
  readonly curl: number;
  readonly length: number;
  readonly phase: number;
  readonly swing: number;
  readonly grip: number;
  readonly lag: number;
  /** Radians it turns to cover the face. */
  readonly veil: number;
  /** It bends along its centre line. A blade turns about its root instead. */
  readonly boneless: boolean;
  /** An octopus's arm, not a claw or a horn. */
  readonly tentacle: boolean;
  /** It has an elbow and a wrist. */
  readonly joint?: Pick<
    JointDef,
    "elbow" | "wrist" | "path" | "holds" | "grasp"
  >;
}

/** Rigs with the same key are one limb: a wing's bones and its skin, or an arm
 * and the orb that it carries. `mx` is -1 for a mirrored copy. */
export const limbKey = (rig: RigDef, mx: number): string =>
  [
    rig.pivot[0] * mx,
    rig.pivot[1],
    rig.phase,
    rig.swing,
    rig.grip,
    (rig.arm?.heading ?? 0) * mx,
    rig.joint?.wrist,
    mx,
  ].join();

const jointAt = (
  { elbow, wrist, path, holds, grasp }: JointDef,
  mx: number,
): Pick<LimbRest, "joint"> => ({
  joint: {
    elbow: [elbow[0] * mx, elbow[1]],
    wrist: [wrist[0] * mx, wrist[1]],
    path: [path[0] * mx, path[1]],
    holds,
    grasp,
  },
});

const atRest = ({ rot }: PartDef, rig: RigDef, mx: number): LimbRest => {
  const { arm, joint, swing = 0, grip = 0, lag = 0, veil = 0 } = rig;
  return {
    key: limbKey(rig, mx),
    root: [rig.pivot[0] * mx, rig.pivot[1]],
    heading: (arm?.heading ?? 0 - (rot?.[2] ?? 0)) * mx,
    curl: (arm?.curl ?? 0) * mx,
    length: arm?.length ?? rig.length,
    phase: rig.phase + (mx < 0 ? (rig.stagger ?? 0) : 0),
    swing: swing * mx,
    grip: grip * mx,
    lag,
    veil: veil * mx,
    boneless: arm !== undefined,
    tentacle: arm?.girth !== undefined,
    ...(joint && jointAt(joint, mx)),
  };
};

export const limbsOf = (parts: readonly PartDef[]): readonly LimbRest[] => {
  const all = parts.flatMap((p) => {
    const { rig } = p;
    if (rig?.kind !== "limb") return [];
    return (p.mirror ? [1, -1] : [1]).map((mx) => atRest(p, rig, mx));
  });
  const first = new Map<string, LimbRest>();
  for (const l of all) if (!first.has(l.key)) first.set(l.key, l);
  return [...first.values()];
};

const known = new Map<string, readonly LimbRest[]>();

/** The limbs of a hull's mesh at a tier (`makeHullMesh`). */
export const hullLimbs = (id: HullId, tier: HullTier): readonly LimbRest[] => {
  const name = `${id}/${tier}`;
  const limbs = known.get(name) ?? limbsOf(formParts(id, TIER_LEVELS[tier]));
  known.set(name, limbs);
  return limbs;
};
