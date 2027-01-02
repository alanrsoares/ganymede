// Limbs with bones: nothing stretches them, and they bend at their joints.
import { expect, test } from "bun:test";
import type { HullTier } from "~/hull/catalog";
import { HORROR_IDS, type HorrorId } from "~/hull/horrors";
import { tiersOf } from "~/hull/ids";
import { hullLimbs, type LimbRest } from "~/hull/limbs";
import { bendArm } from "~/render/overlay/arms";
import { horrorPose } from "~/render/overlay/horror-pose";
import { createLimbs, LIMB_FLOATS } from "~/render/overlay/limbs";
import type { LightCycle } from "~/world";

type Spot = readonly [number, number];
const far = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Where bone `n` of a row takes a spot: `onBone` in ship.wgsl. */
const onBone = (row: Float32Array, n: number, [x, y]: Spot): Spot => {
  const [c, s, tx, ty] = row.subarray(n * 4, n * 4 + 4);
  return [x * c + y * s + tx, y * c - x * s + ty];
};

/** Every limb with bones in the game. */
const jointed = HORROR_IDS.flatMap((hull) =>
  tiersOf(hull).map((tier) => ({ hull, tier })),
).filter(({ hull, tier }) => hullLimbs(hull, tier).some((l) => l.joint));

/** Throw a body about, and look at each of its jointed limbs in every frame. */
const thrash = (
  hull: HorrorId,
  tier: HullTier,
  look: (l: LimbRest, row: Float32Array) => void,
) => {
  const limbs = createLimbs();
  for (let i = 0; i < 90; i++) {
    const dash = Math.floor(i / 12);
    const ship = {
      id: 1,
      x: 0,
      y: 0,
      vx: Math.sin(dash * 1.7) * 9,
      vy: Math.cos(dash * 2.3) * 9,
      hp: 9 - dash,
      maxHp: 9,
      fireCooldown: 26 - (i % 26),
    } as LightCycle;
    limbs.begin();
    limbs.bend({
      hull,
      tier,
      ship,
      heading: i / 9,
      pose: horrorPose(ship, i / 9, undefined, i * 16),
      pulls: [{ x: Math.sin(i), y: Math.cos(i), reach: 0.8, force: -5 }],
      clock: i / 5,
      speed: 1,
      now: i * 16,
    });
    hullLimbs(hull, tier).forEach((l, n) => {
      const o = n * LIMB_FLOATS;
      if (l.joint) look(l, limbs.rows.subarray(o, o + LIMB_FLOATS));
    });
  }
};

test("bones hang together at the joints however a body is thrown", () => {
  expect(jointed.length).toBeGreaterThan(8);
  let gap = 0;
  for (const { hull, tier } of jointed)
    thrash(hull, tier, (l, row) => {
      const { elbow, wrist } = l.joint as NonNullable<LimbRest["joint"]>;
      gap = Math.max(
        gap,
        far(onBone(row, 0, l.root), l.root),
        far(onBone(row, 0, elbow), onBone(row, 1, elbow)),
        far(onBone(row, 1, wrist), onBone(row, 2, wrist)),
      );
    });
  expect(gap).toBeLessThan(1e-5);
});

test("a hand that holds something stays where it is", () => {
  let strays = -1;
  for (const { hull, tier } of jointed)
    thrash(hull, tier, (l, row) => {
      const { wrist, path, holds } = l.joint as NonNullable<LimbRest["joint"]>;
      if (!holds) return;
      const off = far(onBone(row, 2, wrist), wrist);
      strays = Math.max(strays, off - Math.hypot(...path));
      expect(row[8]).toBeCloseTo(1); // it does not turn
    });
  expect(strays).toBeGreaterThan(-1);
  expect(strays).toBeLessThan(0.01);
});

test("an elbow keeps its side and its bones, in reach or out of it", () => {
  for (const side of [1, -1]) {
    const arm = { elbow: [side, 1], wrist: [0, 2] } as const;
    for (const to of [
      [0, 1.5],
      [0, 9],
      [0.01, 0.01],
      [3, -2],
    ] as const) {
      const { elbow, wrist } = bendArm([0, 0], arm, to);
      expect(far([0, 0], elbow)).toBeCloseTo(Math.SQRT2);
      expect(far(elbow, wrist)).toBeCloseTo(Math.SQRT2);
      // Which side of the line from shoulder to wrist the elbow is on.
      const across = elbow[0] * wrist[1] - elbow[1] * wrist[0];
      expect(Math.sign(across)).toBe(side);
    }
  }
});
