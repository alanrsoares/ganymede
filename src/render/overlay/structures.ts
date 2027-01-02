// view: the cosmic structures of a stage floor (world/structures.ts).

import { clamp01 } from "~/engine/physics";
import { smooth } from "~/render/scenery";
import { SHAPE } from "~/render/sprites";
import type { World } from "~/world";
import { BONE_HALF, type Bone, bonesOn } from "~/world/bones";
import {
  beamAngle,
  isSpent,
  PULSAR_CORE,
  pulsarGlow,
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
  for (const bone of bonesOn(world)) if (!bone.ship) drawBone(push, cell, bone);
  for (const s of standing(world)) {
    const glow = s.kind === "pulsar" ? pulsarGlow(world) : 1;
    const size = wardSize(STRUCTURE_REACH[s.kind], cell) * glow;
    const [shape, tint, layer, angle = 0] = LOOKS[s.kind](world, s);
    const [x, y] = [(s.x + 0.5) * cell, (s.y + 0.5) * cell];
    push(x, y, size, size, angle, shape, tint, layer);
  }
};

/** Cells from the pilot to the rim of the gate that shuts. */
const SHUT_REACH = 34;
/** The share of its way at which the two horns meet. */
export const HORNS_MEET = 0.75;

/** The gate that shuts round the pilot who stays. It draws in from outside the
 * ship, its horns meet, and then the sign burns with the ship in it. `still` has
 * it closed from the start, and only its light comes up. */
export const drawShutGate = (
  push: PushFn,
  cell: number,
  world: World,
  shut: number,
  still: boolean,
): void => {
  const pilot = world.ships.items.find((s) => s.id === world.controlledShipId);
  if (!pilot) return;
  const near = still ? 1 : smooth(clamp01(shut / 0.55));
  const met = still ? 1 : smooth(clamp01((shut - 0.4) / (HORNS_MEET - 0.4)));
  const lit = smooth(clamp01((shut - HORNS_MEET) / (1 - HORNS_MEET)));
  const size = wardSize(SHUT_REACH, cell) * (3.5 - 2.5 * near);
  const [r, g, b] = GOLD;
  const seen = smooth(clamp01(shut / 0.3));
  const [x, y] = [(pilot.x + 0.5) * cell, (pilot.y + 0.5) * cell];
  push(x, y, size, size, 0, SHAPE.gate, [r, g, b, seen], 2 + met + lit);
};
