// The bones of a scroll stage lie on the play plane. They stop every shot, the
// pilot's too, and do no harm to a ship that touches them. Like the structures,
// the script and the scroll alone say where each one is.

import { deadBones } from "./migo";
import { bossSpec } from "./mini-boss";
import { ARENA, type Bullet, type StageBone, type World } from "./types";

/** Half the width of a bone at its thick end, in cells. */
export const BONE_HALF = 7;
/** Share of that width that is gone at the tip. */
export const BONE_TAPER = 0.62;

/** A bone on the field: an arc round `(x, y)`. Angles are clockwise from +x, and
 * run from the thick end to the tip. */
export interface Bone extends Omit<StageBone, "at"> {
  readonly y: number;
  /** Half of a dead ship, drawn as one (migo.ts). */
  readonly ship?: true;
}

/** Cells that the bones of a boss fight drift in one gen. */
const DRIFT = 0.5;

/** The bones that drift past the boss in its present phase. The clock is that of
 * its path, which starts again with each phase. */
const adrift = (world: World): readonly Bone[] => {
  const { boss, scrollY } = world;
  const bones = bossSpec(world)?.phases[boss?.phase ?? -1]?.bones;
  if (!boss || !bones || boss.body.moult !== undefined) return [];
  const gone = ((boss.body.stagePath?.age ?? 0) + (boss.dying ?? 0)) * DRIFT;
  return bones.flatMap(({ at, ...bone }) => {
    const edge = bone.r + BONE_HALF;
    if (gone < at) return [];
    const deep = ((gone - at) % (ARENA.h + edge * 2)) - edge;
    return { ...bone, y: scrollY + deep };
  });
};

/** The bones on screen now. */
export const bonesOn = (world: World): readonly Bone[] =>
  (world.config.run?.stage?.bones ?? [])
    .map(({ at, ...bone }) => ({ ...bone, y: -at }))
    .filter(({ y, r }) => {
      const deep = y - world.scrollY;
      return deep > -r - BONE_HALF && deep < ARENA.h + r + BONE_HALF;
    })
    .concat(adrift(world), deadBones(world));

/** How far along the bone this direction is: 0 at the thick end, 1 at the tip. */
const alongOf = ({ root, tip }: Bone, angle: number): number => {
  const turn = Math.PI * 2;
  const mid = (root + tip) / 2;
  const off = angle - mid - Math.round((angle - mid) / turn) * turn;
  return 0.5 + off / (tip - root);
};

/** How far `(x, y)` is outside the arc (+) or inside it (-), if it is level with
 * the bone, and half the width of the bone there. */
const across = (bone: Bone, x: number, y: number) => {
  const [dx, dy] = [x - bone.x, y - bone.y];
  const t = alongOf(bone, Math.atan2(dy, dx));
  if (t < 0 || t > 1) return null;
  const half = BONE_HALF * (1 - BONE_TAPER * t * t);
  return { off: Math.hypot(dx, dy) - bone.r, half };
};

/** Does this bone stop the shot? A fast one can step over it in one tick, so
 * look at where the shot came from too. */
export const stops = (
  bone: Bone,
  { x, y, vx, vy }: Pick<Bullet, "x" | "y" | "vx" | "vy">,
  steps: number,
): boolean => {
  const now = across(bone, x, y);
  if (!now) return false;
  if (Math.abs(now.off) < now.half) return true;
  const before = across(bone, x - vx * steps, y - vy * steps);
  return before !== null && before.off * now.off < 0;
};
