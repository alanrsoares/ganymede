import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { gazeOf } from "~/render/scenery";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { readObjective } from "~/ui/hudState";
import {
  ARENA,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  type Look,
  STAGE_THREE,
  type StageScript,
  setGridBounds,
  syncField,
  type World,
} from "~/world";
import { finds, GAZE, isBurning, widthOf } from "~/world/gaze";
import { tick } from "~/world/tick";
import { cruiseFor, hitRadius, MOULT_GENS } from "~/world/tuning";

/** The slowest hull, with the rank that the stage starts with. */
const SLOWEST = cruiseFor("heavy", 4);

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const PHONE = { w: 210, h: 400 };
type Window = typeof PHONE | undefined;

/** The womb with nothing in it but its eye. */
const EMPTY: StageScript = {
  ...STAGE_THREE,
  entries: [],
  flips: [],
  structures: [],
  choice: undefined,
  looks: undefined,
  landing: undefined,
  boss: undefined,
};
const start = (stage: StageScript, window?: Window): World => {
  setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H, window);
  const run = buildRunConfig("heavy", "normal", "stage", stage);
  const w = initArcadeWorld(7 as Seed, run);
  syncField(w);
  return w;
};
const pilotOf = (w: World) => {
  const pilot = w.ships.items.find((s) => s.id === w.controlledShipId);
  if (!pilot) throw new Error("no pilot");
  return pilot;
};
const life = (w: World): number => pilotOf(w).hp + pilotOf(w).shield;

/** Gens that a person needs to see the light. */
const REACTS = 12;
/** Out of every light by the nearest side that is open. */
const leaves = (w: World): number => {
  const { x, ...me } = pilotOf(w);
  const r = hitRadius(me) + 1;
  const seen = (w.looks ?? []).filter(
    (l) => l.t >= REACTS && l.t < l.warn + GAZE.burn,
  );
  const free = [x, ...seen.flatMap((l) => [l.x - 1, l.x + 1])]
    .map((to, i) => (i === 0 ? to : to + (i % 2 ? -1 : 1) * (GAZE.half + r)))
    .filter((to) => !seen.some((l) => finds(l, to, r)))
    .filter((to) => to > ARENA.x0 + r && to < ARENA.x0 + ARENA.w - r);
  const near = free.toSorted((a, b) => Math.abs(a - x) - Math.abs(b - x))[0];
  return Math.sign(Math.round((near ?? x) - x));
};
const stands = () => 0;

/** One gen, with no shield of time round the pilot. */
const fly = (w: World, sx = 0): World => {
  const items = w.ships.items.map((s) => ({ ...s, invulnTime: 0 }));
  const controlKeys = { ...w.controlKeys, space: false, sx, sy: 0 };
  return tick({ ...w, controlKeys, ships: { ...w.ships, items } }, 1, 0);
};

/** Life lost at the Blink by a pilot of the slowest hull who starts at a share
 * of the way across. */
const lostBy = (
  steer: (w: World) => number,
  window: Window,
  across = 0.5,
): number => {
  const { landing } = STAGE_THREE;
  if (!landing) throw new Error("no Blink");
  let w = start({ ...EMPTY, landing: { ...landing, at: 20 } }, window);
  const x = ARENA.x0 + ARENA.w * across;
  const items = w.ships.items.map((s) => ({ ...s, x }));
  w = { ...w, ships: { ...w.ships, items } };
  let lost = 0;
  let seen = 0;
  while ((w.landed ?? 0) <= landing.gens) {
    const before = life(w);
    const { vx, vy } = pilotOf(w);
    expect(Math.hypot(vx, vy)).toBeLessThan(SLOWEST + 0.1);
    w = fly(w, steer(w));
    lost += Math.max(0, before - life(w));
    if (w.looks?.some((l) => l.t === 0)) seen++;
  }
  expect(seen).toBe(5);
  return lost;
};

test.each([undefined, PHONE])(
  "the slowest hull passes the Blink unhurt if it leaves the light (%p)",
  (window) => {
    for (const across of [0.03, 0.25, 0.5, 0.8, 0.97])
      expect(lostBy(leaves, window, across), `${across}`).toBe(0);
    expect(lostBy(stands, window)).toBeGreaterThan(0);
  },
);

test("the light falls on the pilot, narrows, burns, and goes out", () => {
  let w = start({ ...EMPTY, looks: [{ at: 170, warn: 60 }] });
  while (!w.looks) w = fly(w);
  const [born] = w.looks;
  expect(born.x).toBe(pilotOf(w).x);
  expect(widthOf(born)).toBe(GAZE.wide);
  expect(readObjective(w)?.note).toContain("The eye looks");
  const full = life(w);
  const seen: Look[] = [];
  // It does not follow the pilot, and it hurts nobody before it burns.
  for (; w.looks; w = fly(w, 1)) seen.push(...w.looks);
  expect(new Set(seen.map((l) => l.x))).toEqual(new Set([born.x]));
  expect(seen.filter(isBurning)).toHaveLength(GAZE.burn);
  expect(seen.map(widthOf).toSorted((a, b) => b - a)).toEqual(
    seen.map(widthOf),
  );
  expect(widthOf(seen[60])).toBe(GAZE.half);
  expect(life(w)).toBe(full);
});

test("the pupil turns to the light and lets it go", () => {
  const looking = (...looks: Look[]) => gazeOf({ looks } as unknown as World);
  expect(looking()).toEqual([0, 0]);
  expect(looking({ x: 90, t: 0, warn: 60 })).toEqual([90, 0]);
  expect(looking({ x: 90, t: 60, warn: 60 })).toEqual([90, 1]);
  const pair = { x: 90, t: 70, warn: 60 };
  expect(looking(pair, { x: 200, t: 0, warn: 60 })).toEqual([90, 1]);
  expect(looking(pair, { x: 200, t: 30, warn: 60 })).toEqual([200, 1]);
  const last = 60 + GAZE.burn + GAZE.fade;
  expect(looking({ x: 90, t: last, warn: 60 })).toEqual([90, 0]);
});

test("the eye looks in the last two phases of the boss, and is shut for a moult", () => {
  const phases = STAGE_THREE.boss?.phases ?? [];
  expect(phases.map((p) => p.looks?.length ?? 0)).toEqual([0, 0, 0, 1, 1]);
  const looks = [{ at: 30, warn: 60 }];
  const boss = STAGE_THREE.boss && {
    ...STAGE_THREE.boss,
    phases: [{ ...phases[0], looks }],
  };
  let w = start({ ...EMPTY, length: 1, boss });
  while (!w.looks) w = fly(w);
  if (!w.boss) throw new Error("no boss");
  expect(fly(w).looks).toHaveLength(1);
  const { id } = w.boss.body;
  const items = w.ships.items.map((s) =>
    s.id === id ? { ...s, moult: MOULT_GENS - 5 } : s,
  );
  const moults = fly({ ...w, ships: { ...w.ships, items } });
  expect(moults.boss?.body.moult).toBe(MOULT_GENS - 4);
  expect(moults.looks).toBeUndefined();
  expect(fly({ ...w, boss: { ...w.boss, dying: 1 } }).looks).toBeUndefined();
});
