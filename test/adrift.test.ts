// A beaten ship of the lost patrol goes dark: nothing aims at it, and only the
// pilot can still finish it.

import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { HULL_IDS } from "~/hull/ids";
import { createOverlay } from "~/render/overlay";
import { type FrameInstances, SHIP_LAYOUT } from "~/render/overlay/frame";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  BURST_EXPLOSION,
  BURST_SHIELD,
  type Bullet,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  type LightCycle,
  STAGES,
  type StageFlip,
  setGridBounds,
  update,
  type World,
} from "~/world";
import { cycleLock } from "~/world/lock";
import { tick } from "~/world/tick";
import { SPARE_GENS } from "~/world/tick/adrift";
import { BREAK_MAX_CHARGE } from "~/world/tuning";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const patrol: StageFlip = {
  at: 20,
  banner: "THE LOST PATROL",
  maxGens: 2000,
  offer: true,
  goesDark: true,
  spawns: [{ x: 240, y: 40, shape: "line", count: 3, hull: "scout", level: 1 }],
};

const ticks = (world: World, count: number, steps = 1): World => {
  let w = world;
  // The pilot is no part of these tests: nothing may take a life.
  for (let i = 0; i < count; i++)
    w = tick(
      patch(w, ({ id }) => id === w.controlledShipId, { hp: 99, maxHp: 99 }),
      steps,
      w.age * 16,
    );
  return w;
};

const patch = (
  world: World,
  who: (s: LightCycle) => boolean,
  over: Partial<LightCycle>,
): World => ({
  ...world,
  ships: {
    ...world.ships,
    items: world.ships.items.map((s) => (who(s) ? { ...s, ...over } : s)),
  },
});

/** The first gens of the fight, with no rock, no star and no pickup in it. */
const fight = (flip: StageFlip = patrol): World => {
  const stage = { name: "test", entries: [], flips: [flip] };
  let w = initArcadeWorld(
    7 as Seed,
    buildRunConfig("fighter", "normal", "stage", stage),
  );
  while (w.flip?.phase !== "fight")
    w = ticks({ ...w, asteroids: { items: [], nextId: 1 } }, 1);
  return patch(w, (s) => s.id === w.controlledShipId, {
    x: 240,
    y: w.scrollY + 230,
  });
};

/** One shot in the middle of a ship. */
const shot = (
  world: World,
  { x, y }: LightCycle,
  over: Partial<Bullet> = {},
): World => {
  const bullet: Bullet = {
    id: world.bullets.nextId,
    x,
    y,
    vx: 0,
    vy: -2,
    team: "cyan",
    rgb: [0, 1, 1],
    angle: Math.PI,
    damage: 99,
    life: 60,
    owner: world.controlledShipId ?? -1,
    bounces: 0,
    kind: 0,
    ...over,
  };
  return {
    ...world,
    bullets: { items: [bullet], nextId: bullet.id + 1 },
  };
};

const live = (w: World) =>
  w.ships.items.filter((s) => w.flip?.ids.includes(s.id));
const dark = (w: World) => w.adrift?.hulls ?? [];
const kinds = (before: World, after: World) =>
  after.bursts.items
    .filter((b) => b.id >= before.bursts.nextId)
    .map((b) => b.kind);
const beatOne = (w: World): World => ticks(shot(w, live(w)[0]), 1);
const beatAll = (w: World): World => (live(w).length ? beatAll(beatOne(w)) : w);

test("a beaten ship goes dark, for the points of a kill and without a blast", () => {
  const open = fight();
  const [ship] = live(open);
  const w = beatOne(open);
  expect(live(w)).toHaveLength(2);
  expect(dark(w).map((s) => s.id)).toEqual([ship.id]);
  expect(w.run?.kills).toBe((open.run?.kills ?? 0) + 1);
  expect(w.score.cyan).toBeGreaterThan(open.score.cyan ?? 0);
  expect(kinds(open, w)).toContain(BURST_SHIELD);
  // The points pop where its light goes out.
  expect(w.bursts.items.find((b) => b.points)?.kind).toBe(BURST_SHIELD);
  expect(kinds(open, w)).not.toContain(BURST_EXPLOSION);
});

test("it drifts in the arena, fires at nobody, and nobody aims at it", () => {
  let w = beatOne(fight());
  const [first] = dark(w);
  const at = patch(w, (s) => s.id === w.controlledShipId, {
    x: first.x,
    y: first.y + 40,
  });
  expect(cycleLock({ ...at, lockedTargetId: null }, 1)).not.toBe(first.id);
  for (let i = 0; i < 300; i++) {
    w = ticks(w, 1);
    expect(w.lockedTargetId).not.toBe(first.id);
    expect(w.bullets.items.map((b) => b.owner)).not.toContain(first.id);
  }
  const [s] = dark(w);
  expect(Math.hypot(s.vx, s.vy)).toBeLessThan(0.2);
  expect(Math.hypot(s.vx, s.vy)).toBeGreaterThan(0);
  expect([s.x, s.y]).not.toEqual([first.x, first.y]);
});

test("the card comes when all are dark, and the corridor carries them off", () => {
  const w = ticks(beatAll(fight()), 1);
  expect(dark(w)).toHaveLength(3);
  expect(w.flip?.phase).toBe("resume");
  expect(w.run?.offer).toHaveLength(3);
  const [id] = w.run?.offer ?? [];
  const on = ticks(update({ kind: "pickAugment", id }, w), 60);
  expect(on.adrift?.hulls).toHaveLength(3);
  expect(ticks(on, 900).adrift).toBeUndefined();
});

test("the pilot can finish one, but not with the salvo that beat it", () => {
  const w = beatOne(fight());
  const [ship] = dark(w);
  expect(dark(ticks(shot(w, ship), 1))).toHaveLength(1);

  const later = ticks(w, SPARE_GENS + 1);
  const [hull] = dark(later);
  const other = shot(later, hull, { owner: live(later)[0].id });
  expect(dark(ticks(other, 1))[0].hp).toBe(hull.hp);
  // It stands for three more whole hulls, and the shot flies on.
  expect(hull.hp).toBe(hull.maxHp * 3);
  const worn = ticks(shot(later, hull, { damage: 1 }), 1);
  expect(dark(worn)[0].hp).toBeLessThan(hull.hp);
  expect(worn.bullets.items).toHaveLength(1);
  const mine = shot(later, hull, { damage: 999 });
  const done = ticks(mine, 1);
  expect(dark(done)).toEqual([]);
  expect(kinds(mine, done)).toContain(BURST_EXPLOSION);
  expect(done.run?.kills).toBe(later.run?.kills);
  expect(done.score).toEqual(later.score);
  // One finished ship is beaten too: the card still comes.
  expect(ticks(beatAll(done), 1).run?.offer).toHaveLength(3);
});

test.each([1, 3])(
  "three whole hulls of shots finish it, %d gens a tick",
  (steps) => {
    let w = ticks(beatOne(fight()), SPARE_GENS + 1);
    const fire = () => {
      const [hull] = dark(w);
      const below = { ...hull, y: hull.y + 20 };
      w = ticks(
        shot(w, below, { damage: hull.maxHp * 0.65 }),
        24 / steps,
        steps,
      );
    };
    let shots = 0;
    while (dark(w).length > 0 && shots < 9) {
      fire();
      shots += 1;
    }
    expect(shots).toBe(5); // 5 * 0.65 is the first over 3
  },
);

test("a shot that a live ship stops does not wear the dark one under it", () => {
  const w = ticks(beatOne(fight()), SPARE_GENS + 1);
  const [hull] = dark(w);
  const [other] = live(w);
  const over = patch(w, (s) => s === other, { x: hull.x, y: hull.y, hp: 50 });
  const hit = ticks(shot(over, hull, { damage: 1 }), 1);
  expect(hit.bullets.items).toEqual([]);
  expect(dark(hit)[0].hp).toBe(hull.hp);
});

test("one that outlives the fight still goes dark", () => {
  const open = fight({ ...patrol, maxGens: 60 });
  const w = ticks(beatOne(open), 120);
  expect(w.flip).toBeNull();
  const [late] = w.ships.items.filter((s) => w.adrift?.ids.includes(s.id));
  const hit = ticks(shot(w, late), 1);
  expect(dark(hit).map((s) => s.id)).toContain(late.id);
  expect(kinds(w, hit)).not.toContain(BURST_EXPLOSION);
});

test("nothing can finish one once the fight is over", () => {
  const w = ticks(beatAll(fight()), 1);
  const [id] = w.run?.offer ?? [];
  const on = ticks(update({ kind: "pickAugment", id }, w), SPARE_GENS + 10);
  const [hull] = dark(on);
  expect(dark(ticks(shot(on, hull, { damage: 999 }), 1))).toHaveLength(3);
});

test("the Break makes them dark too", () => {
  const open = fight();
  const me = open.ships.items.find((s) => s.id === open.controlledShipId);
  const near = patch(open, (s) => live(open).includes(s), {
    x: me?.x,
    y: me?.y,
    hp: 1,
    shield: 0,
    invulnTime: 0,
  });
  const run = near.run && { ...near.run, breakCharge: BREAK_MAX_CHARGE };
  const w = update({ kind: "action", actionId: 9 }, { ...near, run });
  expect(live(w)).toEqual([]);
  expect(dark(w)).toHaveLength(3);
  expect(kinds(open, w)).not.toContain(BURST_EXPLOSION);
});

test("one that is rammed goes dark too", () => {
  const open = fight();
  const [ship] = live(open);
  const me = open.ships.items.find((s) => s.id === open.controlledShipId);
  const close = patch(open, (s) => s === ship, {
    x: me?.x,
    y: me?.y,
    hp: 0.01,
    shield: 0,
    invulnTime: 0,
  });
  const w = ticks(close, 1);
  expect(dark(w).map((s) => s.id)).toEqual([ship.id]);
  expect(kinds(open, w)).not.toContain(BURST_EXPLOSION);
});

test("a dark ship is drawn as a bare hull with its light out", () => {
  const w = beatOne(fight());
  const draw = (world: World) =>
    createOverlay().build({ cellPx: 2, now: 5000, world, showHp: true });
  const [frame, without] = [draw(w), draw({ ...w, adrift: undefined })];
  const hulls = (f: FrameInstances) =>
    HULL_IDS.reduce((sum, id) => sum + (f.ships.counts[id][0] ?? 0), 0);
  expect(hulls(frame)).toBe(hulls(without) + 1);
  // The hull and its shadow: no lamplight, no engine, no shield and no bar.
  expect(frame.count).toBe(without.count + 1);
  expect(frame.ships.plumeCount).toBe(without.ships.plumeCount);
  expect(frame.shieldCount).toBe(without.shieldCount);
  const { skin } = dark(w)[0];
  if (!skin) throw new Error("the patrol wears no skin");
  // The dark ones come first, so that they lie under those that fight.
  expect(frame.ships.instances[skin][0][SHIP_LAYOUT.idx.heat]).toBe(-1);
});

test("only the lost patrol goes dark: in the other fights a ship bursts", () => {
  const dim = STAGES.flatMap((s) => s.flips ?? []).filter((f) => f.goesDark);
  expect(dim.map((f) => f.banner)).toEqual(["THE LOST PATROL"]);
  const open = fight({ ...patrol, goesDark: undefined });
  const w = beatOne(open);
  expect(w.adrift).toBeUndefined();
  expect(kinds(open, w)).toContain(BURST_EXPLOSION);
});
