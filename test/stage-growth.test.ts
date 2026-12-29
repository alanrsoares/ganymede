// The pilot's hull grows through a whole campaign: cores raise the gun, ranks
// come slowly, and halfway the hull takes one of two paths.

import { afterEach, expect, test } from "bun:test";
import type { Kv } from "~/drydock/env";
import type { Seed } from "~/engine/rng";
import { loadRun, saveRun } from "~/runtime/savedRun";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  ARCHETYPES,
  ARENA,
  type Archetype,
  type Bullet,
  CORE_KIND,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  type LightCycle,
  MAX_WEAPON,
  PATH_IDS,
  PATHS,
  pathsOf,
  SCROLL_FIELD_W,
  STAGE_ONE,
  STAGE_THREE,
  STAGE_TWO,
  STAGES,
  setGridBounds,
  syncField,
  update,
  type World,
} from "~/world";
import { ARSENAL, type ShotTraits } from "~/world/arsenal";
import { placePickup } from "~/world/factory";
import { tick } from "~/world/tick";
import { BREAK_MAX_CHARGE, COCKPIT_SHARE, levelUpScale } from "~/world/tuning";
import { patchRun, runOf } from "./arcade-helpers";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const launch = (stage = STAGE_ONE, hull: Archetype = "scout"): World => {
  const w = initArcadeWorld(
    7 as Seed,
    buildRunConfig(hull, "normal", "stage", stage),
  );
  syncField(w);
  return w;
};

const pilot = (w: World): LightCycle => {
  const s = w.ships.items.find((x) => x.id === w.controlledShipId);
  if (!s) throw new Error("pilot missing");
  return s;
};

const withPilot = (w: World, patch: Partial<LightCycle>): World => ({
  ...w,
  ships: {
    ...w.ships,
    items: w.ships.items.map((s) =>
      s.id === w.controlledShipId ? { ...s, ...patch } : s,
    ),
  },
});

const withCore = (w: World, dx = 0, dy = 0): World => {
  const { x, y } = pilot(w);
  const core = placePickup(1, x + dx, y + dy, CORE_KIND);
  return { ...w, pickups: { items: [core], nextId: 2 } };
};

const run = (w: World, gens: number): World => {
  let next = w;
  for (let i = 0; i < gens; i++) next = tick(next, 1, i * 16);
  return next;
};

// --- Cores -------------------------------------------------------------------

test("a core comes to the pilot from across the window and raises the gun", () => {
  const w = run(withCore(launch(), 90, -120), 200);
  expect(w.pickups.items).toHaveLength(0);
  expect(runOf(w).weapon).toBe(2);
});

test("a core past the last level mends the shield and fills the Break", () => {
  const worn = patchRun(withPilot(launch(), { shield: 0 }), {
    weapon: MAX_WEAPON,
    breakCharge: 0,
  });
  const w = run(withCore(worn), 5);
  expect(runOf(w).weapon).toBe(MAX_WEAPON);
  expect(runOf(w).breakCharge).toBe(BREAK_MAX_CHARGE);
  expect(pilot(w).shield).toBeCloseTo(pilot(w).maxShield);
});

test("every stage raises the gun, and one core is spare", () => {
  const cores = STAGES.map(
    ({ entries }) => entries.filter((e) => e.drop === CORE_KIND).length,
  );
  expect(Math.min(...cores)).toBeGreaterThan(0);
  expect(cores.reduce((a, b) => a + b)).toBeGreaterThan(MAX_WEAPON - 1);
});

// --- What lasts --------------------------------------------------------------

const GROWN = { weapon: 4, path: "maw", playerLevel: 3, playerXp: 5 } as const;

test("gun, path and rank outlast a death", () => {
  const w = patchRun(withPilot(launch(), { hp: 0, shield: 0 }), GROWN);
  const dead = { ...w, ships: { ...w.ships, items: [] } };
  const back = tick(dead, 1, 16);
  expect(runOf(back)).toMatchObject({ ...GROWN, lives: runOf(w).lives - 1 });
  expect(pilot(back)).toMatchObject({ level: 3, xp: 5 });
});

test("gun, path and rank fly on into the next stage", () => {
  const w = patchRun(withPilot(launch(), { level: 3, xp: 5 }), GROWN);
  const next = update(
    { kind: "nextStage" },
    patchRun({ ...w, winner: "cyan" }, { over: true }),
  );
  expect(runOf(next)).toMatchObject(GROWN);
  expect(pilot(next)).toMatchObject({ level: 3, xp: 5 });
});

test("gun and path come back with a kept run", () => {
  let held: string | null = null;
  const kv: Kv = {
    getItem: () => held,
    setItem: (_key, text) => {
      held = text;
    },
  };
  const world = patchRun(launch(), GROWN);
  saveRun({ world, launched: world.config }, kv);
  expect(loadRun(kv)?.world.run).toMatchObject(GROWN);
});

test("a fresh run at a later stage starts with a fitting gun and rank", () => {
  const kits = STAGES.map((stage) => {
    const { weapon = 1, playerLevel } = runOf(launch(stage));
    return [weapon, playerLevel];
  });
  expect(kits[0]).toEqual([1, 2]);
  for (let i = 1; i < kits.length; i++) {
    expect(kits[i][0]).toBeGreaterThanOrEqual(kits[i - 1][0]);
    expect(kits[i][1]).toBeGreaterThanOrEqual(kits[i - 1][1]);
  }
});

test("ranks come slowly in the stages and nowhere else", () => {
  expect(levelUpScale(0, "scroll")).toBeGreaterThan(9);
  expect(levelUpScale(0, "arcade")).toBe(1);
  expect(levelUpScale(0, "standard")).toBe(1);
});

// --- The choice --------------------------------------------------------------

test("every hull has two paths of its own", () => {
  for (const hull of ARCHETYPES) {
    expect(pathsOf(hull).map((id) => PATHS[id].side)).toEqual(["a", "b"]);
  }
  expect(PATH_IDS).toHaveLength(8);
});

test("the third stage asks for a path once", () => {
  const cruiseGens = Math.ceil((STAGE_THREE.cruise ?? 0) / 0.4);
  const asked = run(launch(STAGE_THREE, "heavy"), cruiseGens + 60);
  expect(runOf(asked).offer).toEqual(pathsOf("heavy"));
  const chosen = update({ kind: "pickAugment", id: "reef" }, asked);
  expect(runOf(chosen)).toMatchObject({ path: "reef", offer: null });
  expect(runOf(chosen).augments).toEqual({});
  expect(runOf(run(chosen, 60)).offer).toBeNull();
});

test("the first two stages ask for no path", () => {
  for (const stage of [STAGE_ONE, STAGE_TWO])
    expect(runOf(run(launch(stage), 60)).offer).toBeNull();
});

// --- The gun -----------------------------------------------------------------

test("every gun fires, and a higher level is worth more", () => {
  for (const guns of Object.values(ARSENAL)) {
    const worth = guns.map(({ barrels, damage, every, special }) => {
      const extra = special
        ? (special.barrels.length * special.damage) / special.nth
        : 0;
      return (barrels.length * damage + extra) / every;
    });
    expect(worth[0]).toBeGreaterThan(0);
    for (let i = 1; i < worth.length; i++)
      expect(worth[i]).toBeGreaterThan(worth[i - 1]);
  }
});

test("the path replaces the gun of the hull", () => {
  const shoot = (w: World) =>
    tick(update({ kind: "controlKeys", ...HELD }, w), 1, 16).bullets.items;
  const ready = withPilot(launch(), { fireCooldown: 0 });
  const plain = shoot(ready);
  const maw = shoot(patchRun(ready, { path: "maw", weapon: 5 }));
  expect(plain).toHaveLength(ARSENAL.scout[0].barrels.length);
  expect(maw).toHaveLength(ARSENAL.maw[4].barrels.length);
  expect(maw[0].look).toEqual({ arm: "maw", level: 5 });
});

test("a short bolt reaches each boss from the lowest place", () => {
  for (const [w, h] of [
    [SCROLL_FIELD_W, DEFAULT_GRID_H],
    [210, 400],
  ]) {
    setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H, { w, h });
    for (const { boss } of STAGES.slice(2)) {
      const low = ARENA.h * (1 - COCKPIT_SHARE) - 8;
      const gap = low - (boss?.holdY ?? 0) - (boss?.radius ?? 0);
      for (const path of ["maw", "reef"] as const) {
        const ready = withPilot(launch(), { fireCooldown: 0 });
        const [bolt] = tick(
          update({ kind: "controlKeys", ...HELD }, patchRun(ready, { path })),
          1,
          16,
        ).bullets.items;
        expect(bolt.life * Math.hypot(bolt.vx, bolt.vy)).toBeGreaterThan(gap);
      }
    }
  }
});

const HELD = {
  up: false,
  down: false,
  left: false,
  right: false,
  space: true,
};

/** The pilot, two foes in a line ahead of it, and one bolt at the first. */
const duel = (traits: ShotTraits, dx = 0): World => {
  const w = launch();
  const me = pilot(w);
  const foe = (id: number, ahead: number): LightCycle => ({
    ...me,
    id,
    colorName: "orange",
    y: me.y - ahead,
    hp: 9,
    maxHp: 9,
    shield: 0,
    invulnTime: 0,
    fireCooldown: 999,
  });
  const bolt: Bullet = {
    id: 1,
    owner: me.id,
    team: me.colorName,
    rgb: [1, 1, 1],
    x: me.x + dx,
    y: me.y - 40,
    vx: 0,
    vy: -4,
    angle: Math.PI,
    life: 60,
    damage: 1,
    bounces: 0,
    kind: 0,
    traits,
  };
  const items = [{ ...me, shield: 0 }, foe(901, 60), foe(902, 84)];
  return {
    ...w,
    ships: { items, nextId: 903 },
    bullets: { items: [bolt], nextId: 2 },
  };
};

const hurt = (w: World): number[] =>
  [901, 902].map((id) => 9 - (w.ships.items.find((s) => s.id === id)?.hp ?? 0));

test("a plain bolt stops in the first foe, a piercing one goes on", () => {
  expect(hurt(run(duel({}), 25)).map((d) => d > 0)).toEqual([true, false]);
  const through = hurt(run(duel({ pierce: 1 }), 25));
  expect(through[0]).toBeGreaterThan(0);
  expect(through[0]).toBeCloseTo(through[1], 0);
});

test("a shell and lightning reach the foe behind", () => {
  for (const traits of [{ blast: 30 }, { arc: 1 }])
    expect(hurt(run(duel(traits), 25)).every((d) => d > 0)).toBe(true);
});

test("a seeking bolt turns to a foe it would miss", () => {
  expect(hurt(run(duel({}, 30), 25))).toEqual([0, 0]);
  expect(Math.max(...hurt(run(duel({ seek: 0.2 }, 30), 25)))).toBeGreaterThan(
    0,
  );
});

test("a seeking bolt leaves the foe it went through for the next one", () => {
  const w = duel({ pierce: 1, seek: 0.2 }, 14);
  const [bolt] = w.bullets.items;
  const past = { ...bolt, y: bolt.y - 32, struck: [901] };
  const items = w.ships.items.map((s) =>
    s.id === 902 ? { ...s, x: s.x + 70 } : s,
  );
  const next = run(
    {
      ...w,
      ships: { ...w.ships, items },
      bullets: { ...w.bullets, items: [past] },
    },
    1,
  );
  expect(next.bullets.items[0].vx).toBeGreaterThan(0);
});

test("a bite mends the shield of the pilot", () => {
  const bitten = pilot(run(duel({ drink: 0.5 }), 10)).shield;
  expect(bitten).toBeGreaterThan(pilot(run(duel({}), 10)).shield + 0.4);
});
