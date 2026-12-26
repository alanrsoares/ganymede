// view: the cosmic structures of a stage floor (world/structures.ts).

import { SHAPE } from "~/render/sprites";
import type { World } from "~/world";
import { BONE_HALF, type Bone, bonesOn } from "~/world/bones";
import {
  beamAngle,
  isSpent,
  PULSAR_CORE,
  STAR_CORE,
  STRUCTURE_REACH,
  type Standing,
  standing,
} from "~/world/structures";
import { wardSize } from "./field";
import type { PushFn } from "./push";

const EMBER: [number, number, number, number] = [1.0, 0.36, 0.14, 1];
const GOLD: [number, number, number, number] = [1.0, 0.8, 0.3, 1];

const VIOLET: [number, number, number, number] = [0.66, 0.36, 1.0, 1];

type Look = readonly [
  shape: number,
  tint: [number, number, number, number],
  layer: number,
  angle?: number,
];

const LOOKS: Record<Standing["kind"], (w: World, s: Standing) => Look> = {
  star: () => [SHAPE.dead, EMBER, STAR_CORE / STRUCTURE_REACH.star],
  gate: (w, s) => [SHAPE.gate, GOLD, isSpent(w, s) ? 1 : 0],
  // The quad turns the other way from the sim's angle (overlay.wgsl `vs`).
  pulsar: (w, s) => [
    SHAPE.pulsar,
    VIOLET,
    PULSAR_CORE / STRUCTURE_REACH.pulsar,
    -beamAngle(w, s),
  ],
};

/** The quad fits the arc and not its whole circle, which would be mostly empty. */
const drawBone = (push: PushFn, cell: number, bone: Bone): void => {
  const { r, root, tip } = bone;
  const mid = (root + tip) / 2;
  const half = Math.abs(tip - root) / 2;
  const edge = (BONE_HALF + 2) / r;
  const near = Math.cos(half) * (1 - edge) - edge;
  const [hx, hy] = [(1 + edge - near) / 2, Math.sin(half) * (1 + edge) + edge];
  const cx = near + hx;
  push(
    (bone.x + cx * r * Math.cos(mid) + 0.5) * cell,
    (bone.y + cx * r * Math.sin(mid) + 0.5) * cell,
    hx * r * cell,
    hy * r * cell,
    -mid,
    SHAPE.bone,
    [hx, hy, cx, half],
    (Math.sign(tip - root) * BONE_HALF) / r,
  );
};

export const drawStructures = (
  push: PushFn,
  cell: number,
  world: World,
): void => {
  for (const bone of bonesOn(world)) drawBone(push, cell, bone);
  for (const s of standing(world)) {
    const size = wardSize(STRUCTURE_REACH[s.kind], cell);
    const [shape, tint, layer, angle = 0] = LOOKS[s.kind](world, s);
    const [x, y] = [(s.x + 0.5) * cell, (s.y + 0.5) * cell];
    push(x, y, size, size, angle, shape, tint, layer);
  }
};
