// How limbs bend: the water drags them, they swing past, and they never tear.
import { expect, test } from "bun:test";
import { makeHullMesh } from "~/hull/bake";
import { type HullTier, TIER_LEVELS } from "~/hull/catalog";
import { HORROR_IDS, type HorrorId } from "~/hull/horrors";
import { tiersOf } from "~/hull/ids";
import { hullLimbs } from "~/hull/limbs";
import { meshStride } from "~/render/mesh";
import { horrorPose } from "~/render/overlay/horror-pose";
import {
  createLimbs,
  JOINTS,
  LIMB_FLOATS,
  MAX_LIMBS,
} from "~/render/overlay/limbs";
import type { Pull } from "~/render/overlay/pulls";
import type { LightCycle } from "~/world";

const FRAME = 1000 / 60;
const ship = (over: Partial<LightCycle> = {}): LightCycle =>
  ({
    id: 7,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    hp: 9,
    maxHp: 9,
    fireCooldown: 0,
    ...over,
  }) as LightCycle;

/** Swims one body; its idle clock stands still, so only the water moves it. */
const pool = (
  hull: HorrorId,
  tier: 0 | 1 | 2 = 0,
  pulls: readonly Pull[] = [],
) => {
  const limbs = createLimbs();
  let now = 0;
  const swim = (s: LightCycle, frames = 1, ms = FRAME) => {
    for (let i = 0; i < frames; i++) {
      now += ms;
      limbs.begin();
      limbs.bend({
        hull,
        tier,
        ship: s,
        heading: 0,
        pose: horrorPose(s, 0, undefined, now),
        pulls,
        clock: 0,
        speed: 1,
        now,
      });
    }
  };
  /** Where the tip of limb `n` is, across the body and along it. */
  const tip = (n: number) => {
    const l = hullLimbs(hull, tier)[n];
    let [x, y] = l.root;
    for (let j = 1; j <= JOINTS; j++) {
      const s = j / JOINTS;
      const a =
        l.heading + l.curl * s ** 1.35 + limbs.rows[n * LIMB_FLOATS + j];
      x += (Math.sin(a) * l.length) / JOINTS;
      y += (Math.cos(a) * l.length) / JOINTS;
    }
    return { x, y };
  };
  return { limbs, swim, tip };
};

// The mite's tail hangs straight aft.
const TAIL = hullLimbs("mite", 0).findIndex(
  (l) => l.tentacle && l.root[0] === 0,
);

const tailAfter = (vx: number) => {
  const p = pool("mite");
  p.swim(ship({ vx }), 120);
  return p.tip(TAIL).x;
};

test("a tail streams away from where the body goes", () => {
  const rest = tailAfter(0);
  expect(tailAfter(2)).toBeLessThan(rest - 0.3);
  expect(tailAfter(-2)).toBeGreaterThan(rest + 0.3);
});

test("a tail swings past its rest when the body stops, then settles", () => {
  const p = pool("mite");
  const rest = tailAfter(0);
  p.swim(ship({ vx: 2 }), 120);
  let past = 0;
  for (let i = 0; i < 60; i++) {
    p.swim(ship());
    past = Math.max(past, p.tip(TAIL).x - rest);
  }
  expect(past).toBeGreaterThan(0.1);
  p.swim(ship(), 240);
  expect(p.tip(TAIL).x).toBeCloseTo(rest, 1);
});

test("a coil holds as far as its grip says, and lets go from root to tip", () => {
  const p = pool("mite");
  const angles = () =>
    [6, JOINTS].map((j) => p.limbs.rows[TAIL * LIMB_FLOATS + j]);
  p.swim(ship(), 120);
  const rest = angles();
  p.swim(ship({ fireCooldown: 6 }), 240); // clenchFor: fully coiled
  const held = angles().map((a, n) => a - rest[n]);
  expect(held[1]).toBeCloseTo(-hullLimbs("mite", 0)[TAIL].grip, 1);
  p.swim(ship(), 7);
  const left = angles().map((a, n) => (a - rest[n]) / held[n]);
  expect(left[0]).toBeLessThan(0.9);
  expect(left[1]).toBeGreaterThan(0.97);
});

test("bones hold a wing open in a stream that sweeps a tail aside", () => {
  const wing = hullLimbs("nightgaunt", 0).findIndex((l) => !l.boneless);
  const tip = (vx: number, vy: number): number => {
    const p = pool("nightgaunt");
    p.swim(ship({ vx, vy }), 240);
    return p.limbs.rows[wing * LIMB_FLOATS + JOINTS];
  };
  expect(wing).toBeGreaterThanOrEqual(0);
  for (const [vx, vy] of [
    [-3, 0],
    [3, 0],
    [0, 3],
  ])
    expect(Math.abs(tip(vx, vy) - tip(0, 0))).toBeLessThan(0.5);
});

test("a view held still does not depend on the view before it", () => {
  const bent = (tiers: readonly HullTier[], now: number): number[] => {
    const limbs = createLimbs();
    for (const tier of tiers) {
      const it = ship({ vx: tier });
      limbs.begin();
      limbs.bend({
        hull: "seraph",
        tier,
        ship: it,
        heading: 0,
        pose: horrorPose(it, 0, undefined, now),
        pulls: [],
        clock: 1,
        speed: 1,
        now,
      });
    }
    return [...limbs.rows.subarray(0, limbs.count * LIMB_FLOATS)];
  };
  expect(bent([0, 1, 2], 700)).toEqual(bent([2], 700));
  expect(bent([2, 2, 2], 700)).toEqual(bent([2], 700)); // paused: no drift
});

test("a tail leans to a well, and a hull shoves it aside", () => {
  const still = pool("mite");
  still.swim(ship(), 120);
  const { x: rest, y } = still.tip(TAIL);
  const beside = (x: number, force: number): number => {
    const p = pool("mite", 0, [{ x, y, reach: 1.5, force }]);
    p.swim(ship(), 120);
    return p.tip(TAIL).x;
  };
  expect(beside(rest + 1, 1)).toBeGreaterThan(rest + 0.1);
  expect(beside(rest - 1, 1)).toBeLessThan(rest - 0.1);
  expect(beside(rest + 0.4, -5)).toBeLessThan(rest - 0.1);
  expect(beside(rest - 0.4, -5)).toBeGreaterThan(rest + 0.1);
});

test("no speed, turn, hull or gap in time tears a limb", () => {
  const near: Pull[] = [];
  const p = pool("dreamer", 2, near);
  let worst = 0;
  for (let i = 0; i < 600; i++) {
    const dash = Math.floor(i / 12); // it darts about five times a second
    const at = { vx: Math.sin(dash * 1.7) * 9, vy: Math.cos(dash * 2.3) * 9 };
    const [x, y] = [Math.sin(i / 9) * 2, Math.cos(i / 7) * 2]; // through them
    near[0] = { x, y, reach: 0.6, force: -5 };
    p.swim(ship({ ...at, hp: 9 - (dash % 9) }), 1, i % 50 ? FRAME : 3000);
    const rows = p.limbs.rows.subarray(0, p.limbs.count * LIMB_FLOATS);
    rows.forEach((a, k) => {
      if (k % LIMB_FLOATS > 1)
        worst = Math.max(worst, Math.abs(a - rows[k - 1]));
      else if (!Number.isFinite(a)) worst = Number.NaN;
    });
  }
  // A tip rolled tight by its muscle turns about one radian for each joint.
  expect(worst).toBeLessThan(1.5);
});

test("every limb in a mesh has its own row, and the biggest body has room", () => {
  const bodies = HORROR_IDS.flatMap((id) =>
    tiersOf(id).map((tier) => [id, tier] as const),
  );
  for (const [id, tier] of bodies) {
    const mesh = makeHullMesh(id, TIER_LEVELS[tier]);
    const used = new Set<number>();
    for (let i = 0; i < mesh.data.length; i += meshStride(mesh))
      if (mesh.data[i + 12] % 8 === 0 && mesh.data[i + 11] > 0)
        used.add(mesh.data[i + 20]);
    const { length } = hullLimbs(id, tier);
    expect(used.size).toBe(length);
    expect(Math.max(...used)).toBe(length - 1);
    expect(length).toBeLessThan(MAX_LIMBS / 4);
  }
});

test("the Seraph comes in with its face covered, and opens both wings alike", () => {
  // It flies no water here, so all that turns a wing is the veil.
  const comes = (age: number, over: Partial<LightCycle> = {}) =>
    ship({
      skin: "seraph",
      stagePath: { kind: "prowl", age, anchorX: 0 },
      ...over,
    });
  const veil = (s: LightCycle) => horrorPose(s, 0, undefined, 0).veil;
  expect([0, 40, 130, 500].map((age) => veil(comes(age)))).toEqual([
    1, 1, 0, 0,
  ]);
  expect(veil(comes(0, { form: 1 }))).toBe(0);
  expect(veil(comes(0, { skin: "dreamer" }))).toBe(0);

  const limbs = hullLimbs("seraph", 0);
  const wings = limbs.flatMap((l, n) => (l.veil ? [{ l, n }] : []));
  expect(wings).toHaveLength(2);
  const across = (age: number) => {
    const p = pool("seraph");
    p.swim(comes(age));
    return wings.map(({ n }) => p.tip(n).x);
  };
  const [left, right] = across(130);
  expect(left).toBeLessThan(-1);
  expect(right).toBeGreaterThan(1);
  for (const x of across(0)) expect(Math.abs(x)).toBeLessThan(0.4);
});
