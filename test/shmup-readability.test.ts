import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { createOverlay } from "~/render/overlay";
import { drawBolts, drawBursts } from "~/render/overlay/projectiles";
import type { PushFn } from "~/render/overlay/push";
import { rendOf } from "~/render/overlay/ships";
import { SHAPE } from "~/render/sprites";
import {
  detectImpactEvents,
  initLoopState,
  stepSimulation,
} from "~/runtime/frame";
import {
  BOLT_EYE,
  BOLT_SPIT,
  BURST_COUNTER,
  BURST_DETONATION,
  BURST_EMP,
  BURST_EXPLOSION,
  BURST_IMPACT,
  BURST_MUZZLE,
  BURST_SHIELD,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  type MatchConfig,
  STAGE_ONE,
  setGridBounds,
  syncField,
  update,
  type World,
} from "~/world";
import { ARSENAL, type Arm } from "~/world/arsenal";
import {
  BOSS_BURST_GENS,
  BOSS_CLEAR_GENS,
  burstLife,
  DEFAULT_CONFIG,
} from "~/world/tuning";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const scrollConfig: MatchConfig = {
  ...DEFAULT_CONFIG,
  format: "scroll",
  reinforceGens: 0,
  run: {
    playerRole: "pilot",
    difficulty: "normal",
    playerTeam: "cyan",
    playerArchetype: "fighter",
    victory: { kind: "none" },
    defeat: { kind: "lives", count: 3 },
    enemyTeams: ["orange"],
    stage: STAGE_ONE,
  },
};

const scrollWorld = (): World => {
  const w = initArcadeWorld(7 as Seed, scrollConfig);
  syncField(w);
  return w;
};

test("scroll mode renders enemy bullets as high-contrast living shots and player shots translucent", () => {
  const w: World = {
    ...scrollWorld(),
    bullets: {
      items: [
        {
          id: 1,
          x: 100,
          y: 100,
          vx: 0,
          vy: 1,
          team: "orange",
          rgb: [1, 0.5, 0],
          angle: 0,
          damage: 1,
          life: 40,
          owner: 99,
          bounces: 0,
          kind: BOLT_EYE,
        },
        {
          id: 2,
          x: 120,
          y: 120,
          vx: 0,
          vy: -1,
          team: "cyan",
          rgb: [0, 1, 1],
          angle: Math.PI,
          damage: 1,
          life: 40,
          owner: 1,
          bounces: 0,
          kind: 0,
        },
      ],
      nextId: 3,
    },
  };
  const calls: { shape: number; rgba: readonly number[]; layer: number }[] = [];
  const push: PushFn = (_x, _y, _w, _h, _rot, shape, rgba, layer = 0) => {
    calls.push({ shape, rgba, layer });
  };
  drawBolts(push, 4, 4, 1000, w);
  expect(calls).toHaveLength(3);
  // Enemy bullet → one opaque living shot; the layer's whole part picks it.
  expect(calls[0].shape).toBe(SHAPE.spawn);
  expect(calls[0].rgba[3]).toBe(1);
  expect(Math.floor(calls[0].layer)).toBe(BOLT_EYE - BOLT_SPIT);
  // Player bullet → translucent SHAPE.bolt + SHAPE.sprite.
  expect(calls[1].shape).toBe(SHAPE.bolt);
  expect(calls[1].rgba[3]).toBeLessThan(0.75);
  expect(calls[2].shape).toBe(SHAPE.sprite);
});

test("no gun of the pilot fires in the enemy's colours or shape", () => {
  const w = scrollWorld();
  const [cx, cy] = [100, 100];
  for (const arm of Object.keys(ARSENAL) as Arm[])
    for (const level of [1, 5])
      for (const special of [false, true]) {
        const look = { arm, level, special };
        const calls: { shape: number; rgba: readonly number[] }[] = [];
        const push: PushFn = (_x, _y, _w, _h, _rot, shape, rgba) => {
          calls.push({ shape, rgba });
        };
        const shot = {
          ...{ id: 1, x: cx, y: cy, vx: 0, vy: -1, angle: Math.PI },
          ...{ team: "cyan", rgb: [0, 1, 1] as const, damage: 1, life: 40 },
          ...{ owner: 1, bounces: 0, kind: 0, look },
        };
        drawBolts(push, 4, 4, 1000, {
          ...w,
          bullets: { items: [shot], nextId: 2 },
        });
        expect(calls.length, arm).toBeGreaterThan(0);
        for (const { shape, rgba } of calls) {
          expect(shape, arm).not.toBe(SHAPE.spawn);
          expect(rgba[1], arm).toBeGreaterThanOrEqual(0.6);
        }
      }
});

test("holding Focus adds the 2-layer core hitbox indicator to the overlay frame", () => {
  const overlay = createOverlay();
  const base = scrollWorld();
  const focused = update(
    {
      kind: "controlKeys",
      up: false,
      down: false,
      left: false,
      right: false,
      space: false,
      focus: true,
    },
    base,
  );
  const baseCount = overlay.build({
    cellPx: 4,
    now: 100,
    world: base,
    showHp: false,
  }).count;
  const focusCount = overlay.build({
    cellPx: 4,
    now: 100,
    world: focused,
    showHp: false,
  }).count;
  expect(focusCount - baseCount).toBe(2);
});

test("Break Special and Boss phase transitions trigger hitstop and flash, pausing sim ticks", () => {
  const state = initLoopState();
  const w0 = scrollWorld();
  // Seed baseline breakCharge = 100.
  expect(detectImpactEvents(w0, state, 1000)).toBe(false);

  // Trigger Break Special (breakCharge drops 100 → 0).
  const afterBreak = update({ kind: "action", actionId: 9 }, w0);
  expect(detectImpactEvents(afterBreak, state, 1016)).toBe(true);
  expect(state.hitstopUntil).toBeGreaterThan(1016);
  expect(state.flash).toBeGreaterThan(0.5);

  // While inside hitstop, stepSimulation skips dispatching ticks.
  let ticked = 0;
  stepSimulation(
    () => 1,
    () => {
      ticked += 1;
    },
    0.016,
    1030,
    0,
    state,
  );
  expect(ticked).toBe(0);
  // Once hitstop expires, ticks resume normally.
  stepSimulation(
    () => 1,
    () => {
      ticked += 1;
    },
    0.016,
    state.hitstopUntil + 1,
    0,
    state,
  );
  expect(ticked).toBe(1);

  // Boss phase break triggers impact punch as well.
  const body = afterBreak.ships.items[0];
  const bossP0: World = {
    ...afterBreak,
    boss: { shipId: 99, name: "VALKYRIE-01", phase: 0, maxHp: 80, body },
  };
  detectImpactEvents(bossP0, state, 2000);
  const bossP1: World = {
    ...bossP0,
    boss: { shipId: 99, name: "VALKYRIE-01", phase: 1, maxHp: 80, body },
  };
  expect(detectImpactEvents(bossP1, state, 2016)).toBe(true);
  expect(state.hitstopUntil).toBeGreaterThan(2016);

  // The kill punch waits for the body to burst, not for the killing blow.
  const dying = (gens: number): World => ({
    ...bossP1,
    boss: bossP1.boss && { ...bossP1.boss, dying: gens },
  });
  expect(detectImpactEvents(dying(1), state, 3000)).toBe(false);
  expect(detectImpactEvents(dying(BOSS_BURST_GENS), state, 3016)).toBe(true);
  expect(detectImpactEvents(dying(BOSS_BURST_GENS + 1), state, 3032)).toBe(
    false,
  );

  // A Break Special on the same step must not swallow the longer boss punch.
  const both = initLoopState();
  detectImpactEvents({ ...dying(1), run: w0.run }, both, 4000);
  detectImpactEvents(dying(BOSS_BURST_GENS), both, 4016);
  expect(both.hitstopUntil).toBe(4016 + 90);
});

test("a dead boss comes apart in the shader's time: the limbs, the burst, the rest", async () => {
  const wgsl = await Bun.file("src/shaders/ship.wgsl").text();
  const burst = Number(/const BURST_AT = ([\d.]+);/.exec(wgsl)?.[1]);
  expect(rendOf(0)).toBe(0);
  expect(rendOf(BOSS_BURST_GENS - 1)).toBeLessThan(burst);
  expect(rendOf(BOSS_BURST_GENS)).toBe(burst);
  expect(rendOf(BOSS_CLEAR_GENS)).toBe(1);
});

test("every blast is one drawing, gone before the sim drops it", () => {
  const w = scrollWorld();
  for (const kind of [
    BURST_EXPLOSION,
    BURST_DETONATION,
    BURST_MUZZLE,
    BURST_IMPACT,
    BURST_EMP,
    BURST_SHIELD,
    BURST_COUNTER,
  ]) {
    const burst = { id: 40, x: 0, y: 0, start: 1000, variant: 0, kind };
    const drawnAt = (now: number): number[] => {
      const shapes: number[] = [];
      const push: PushFn = (_x, _y, _w, _h, _r, shape) => {
        shapes.push(shape);
      };
      drawBursts(push, 4, 4, now, {
        ...w,
        bursts: { items: [burst], nextId: 41 },
      });
      return shapes;
    };
    expect(drawnAt(1050)).toEqual([SHAPE.blast]);
    expect(drawnAt(1000 + burstLife(burst))).toEqual([]);
  }
});
